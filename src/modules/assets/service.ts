import type { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { can, type AuthUserContext } from "@/modules/auth/service";
import type { AssetCategoryInput } from "./schema";

export async function listAssetCategories(user: AuthUserContext) {
  const [canRead, canManage] = await Promise.all([
    can(user, "asset.read", null),
    can(user, "catalog.manage", null),
  ]);

  if (!canRead && !canManage) {
    return { categories: [], canManage: false };
  }

  const categories = await prisma.assetCategory.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { name: "asc" },
  });

  return { categories, canManage };
}

export async function upsertAssetCategory(user: AuthUserContext, input: AssetCategoryInput) {
  const allowed = await can(user, "catalog.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền quản lý loại tài sản.");
  }

  return prisma.$transaction(async (tx) => {
    if (!input.id) {
      const created = await tx.assetCategory.create({
        data: {
          organizationId: user.organizationId,
          code: input.code,
          name: input.name,
          shortCode: input.shortCode ?? null,
          trackingMode: input.trackingMode,
          codePattern: input.codePattern ?? null,
          attributeSchema: input.attributeSchema as unknown as Prisma.InputJsonValue,
          isActive: input.isActive,
        },
      });
      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_ASSET_CATEGORY",
          entityType: "ASSET_CATEGORY",
          entityId: created.id,
          afterData: created,
        },
        tx
      );
      return created;
    }

    const existing = await tx.assetCategory.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Loại tài sản không tồn tại.");
    }

    if (existing.trackingMode !== input.trackingMode) {
      const [assetCount, stockCount] = await Promise.all([
        tx.asset.count({ where: { organizationId: user.organizationId, categoryId: existing.id } }),
        tx.assetStock.count({
          where: { organizationId: user.organizationId, categoryId: existing.id },
        }),
      ]);
      if (assetCount > 0 || stockCount > 0) {
        throw new Error("Không thể đổi chế độ theo dõi khi loại tài sản đã có dữ liệu tài sản.");
      }
    }

    const updated = await tx.assetCategory.update({
      where: { id: existing.id },
      data: {
        code: input.code,
        name: input.name,
        shortCode: input.shortCode ?? null,
        trackingMode: input.trackingMode,
        codePattern: input.codePattern ?? null,
        attributeSchema: input.attributeSchema as unknown as Prisma.InputJsonValue,
        isActive: input.isActive,
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ASSET_CATEGORY",
        entityType: "ASSET_CATEGORY",
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );

    return updated;
  });
}
