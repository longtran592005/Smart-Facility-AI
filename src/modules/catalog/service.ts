import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { can, type AuthUserContext } from "@/modules/auth/service";
import type { LocationTypeInput, RoomTemplateInput, RoomTypeInput, SystemStatusInput } from "./schema";

async function assertCatalogManage(user: AuthUserContext) {
  const allowed = await can(user, "catalog.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền quản lý danh mục cấu hình.");
  }
}

export async function listCatalogData(user: AuthUserContext) {
  const [canReadLoc, canManageCatalog] = await Promise.all([
    can(user, "location.read", null),
    can(user, "catalog.manage", null),
  ]);
  if (!canReadLoc && !canManageCatalog) {
    return { roomTypes: [], locationTypes: [], systemStatuses: [], canManage: false };
  }

  const [roomTypes, locationTypes, systemStatuses] = await Promise.all([
    prisma.roomType.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { name: "asc" },
    }),
    prisma.locationType.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { levelOrder: "asc" },
    }),
    prisma.systemStatus.findMany({
      where: { organizationId: user.organizationId },
      orderBy: [{ entityType: "asc" }, { sortOrder: "asc" }],
    }),
  ]);

  return { roomTypes, locationTypes, systemStatuses, canManage: canManageCatalog };
}

export async function upsertRoomType(user: AuthUserContext, input: RoomTypeInput) {
  await assertCatalogManage(user);

  return prisma.$transaction(async (tx) => {
    if (!input.id) {
      const created = await tx.roomType.create({
        data: {
          organizationId: user.organizationId,
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          defaultCapacity: input.defaultCapacity,
          isActive: input.isActive,
        },
      });
      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_ROOM_TYPE",
          entityType: "ROOM_TYPE",
          entityId: created.id,
          afterData: created,
        },
        tx
      );
      return created;
    }

    const existing = await tx.roomType.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Loại phòng không tồn tại.");
    }

    if (existing.code !== input.code) {
      const inUse = await tx.location.count({
        where: { organizationId: user.organizationId, roomTypeId: existing.id },
      });
      const inTpl = await tx.roomTemplate.count({
        where: { organizationId: user.organizationId, roomTypeId: existing.id },
      });
      if (inUse > 0 || inTpl > 0) {
        throw new Error("Không thể đổi mã loại phòng đang được sử dụng.");
      }
    }

    const updated = await tx.roomType.update({
      where: { id: existing.id },
      data: {
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        defaultCapacity: input.defaultCapacity,
        isActive: input.isActive,
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ROOM_TYPE",
        entityType: "ROOM_TYPE",
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );
    return updated;
  });
}

export async function upsertLocationType(user: AuthUserContext, input: LocationTypeInput) {
  await assertCatalogManage(user);

  return prisma.$transaction(async (tx) => {
    if (!input.id) {
      const created = await tx.locationType.create({
        data: {
          organizationId: user.organizationId,
          code: input.code,
          name: input.name,
          levelOrder: input.levelOrder,
          canBeRoot: input.canBeRoot,
          isActive: input.isActive,
        },
      });
      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_LOCATION_TYPE",
          entityType: "LOCATION_TYPE",
          entityId: created.id,
          afterData: created,
        },
        tx
      );
      return created;
    }

    const existing = await tx.locationType.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Loại vị trí không tồn tại.");
    }

    if (existing.code !== input.code) {
      const inUse = await tx.location.count({
        where: { organizationId: user.organizationId, typeId: existing.id },
      });
      if (inUse > 0) {
        throw new Error("Không thể đổi mã loại vị trí đang được sử dụng.");
      }
    }

    const updated = await tx.locationType.update({
      where: { id: existing.id },
      data: {
        code: input.code,
        name: input.name,
        levelOrder: input.levelOrder,
        canBeRoot: input.canBeRoot,
        isActive: input.isActive,
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_LOCATION_TYPE",
        entityType: "LOCATION_TYPE",
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );
    return updated;
  });
}

export async function upsertSystemStatus(user: AuthUserContext, input: SystemStatusInput) {
  await assertCatalogManage(user);

  return prisma.$transaction(async (tx) => {
    if (!input.id) {
      if (input.isDefault) {
        await tx.systemStatus.updateMany({
          where: { organizationId: user.organizationId, entityType: input.entityType },
          data: { isDefault: false },
        });
      }
      const created = await tx.systemStatus.create({
        data: {
          organizationId: user.organizationId,
          entityType: input.entityType,
          code: input.code,
          name: input.name,
          color: input.color,
          sortOrder: input.sortOrder,
          isDefault: input.isDefault,
          hidesFromScope: input.hidesFromScope,
          isActive: input.isActive,
        },
      });
      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_SYSTEM_STATUS",
          entityType: "SYSTEM_STATUS",
          entityId: created.id,
          afterData: created,
        },
        tx
      );
      return created;
    }

    const existing = await tx.systemStatus.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Trạng thái không tồn tại.");
    }

    if (existing.isDefault && !input.isActive) {
      throw new Error(
        "Không thể ngừng dùng trạng thái mặc định nếu chưa chọn trạng thái mặc định khác thay thế."
      );
    }

    if (existing.isDefault && !input.isDefault) {
      const anotherDefault = await tx.systemStatus.findFirst({
        where: {
          organizationId: user.organizationId,
          entityType: existing.entityType,
          isDefault: true,
          isActive: true,
          id: { not: existing.id },
        },
        select: { id: true },
      });
      if (!anotherDefault) {
        throw new Error(
          "Phải chọn trạng thái khác làm mặc định trước khi bỏ mặc định của trạng thái này."
        );
      }
    }

    if (existing.code !== input.code) {
      const usedCount =
        existing.entityType === "LOCATION"
          ? await tx.location.count({
              where: { organizationId: user.organizationId, status: existing.code },
            })
          : await tx.asset.count({
              where: { organizationId: user.organizationId, status: existing.code },
            });
      if (usedCount > 0) {
        throw new Error("Không thể đổi mã trạng thái đang được sử dụng.");
      }
    }

    if (input.isDefault) {
      await tx.systemStatus.updateMany({
        where: {
          organizationId: user.organizationId,
          entityType: existing.entityType,
          id: { not: existing.id },
        },
        data: { isDefault: false },
      });
    }

    const updated = await tx.systemStatus.update({
      where: { id: existing.id },
      data: {
        code: input.code,
        name: input.name,
        color: input.color,
        sortOrder: input.sortOrder,
        isDefault: input.isDefault,
        hidesFromScope: input.hidesFromScope,
        isActive: input.isActive,
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_SYSTEM_STATUS",
        entityType: "SYSTEM_STATUS",
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );
    return updated;
  });
}

export async function listRoomTemplates(user: AuthUserContext) {
  const [canRead, canManage] = await Promise.all([
    can(user, "location.read", null),
    can(user, "catalog.manage", null),
  ]);

  if (!canRead && !canManage) {
    return { templates: [], roomTypes: [], assetCategories: [], canManage: false };
  }

  const [templates, roomTypes, assetCategories] = await Promise.all([
    prisma.roomTemplate.findMany({
      where: { organizationId: user.organizationId },
      include: {
        roomType: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            category: {
              select: { id: true, code: true, name: true, trackingMode: true },
            },
          },
          orderBy: { category: { name: "asc" } },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.roomType.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.assetCategory.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, trackingMode: true },
    }),
  ]);

  return { templates, roomTypes, assetCategories, canManage };
}

export async function upsertRoomTemplate(user: AuthUserContext, input: RoomTemplateInput) {
  await assertCatalogManage(user);

  const uniqueCategoryIds = new Set(input.items.map((i) => i.categoryId));
  if (uniqueCategoryIds.size !== input.items.length) {
    throw new Error("Không được chọn trùng loại tài sản trong cùng một mẫu phòng.");
  }

  const roomType = await prisma.roomType.findFirst({
    where: { id: input.roomTypeId, organizationId: user.organizationId, isActive: true },
    select: { id: true },
  });
  if (!roomType) {
    throw new Error("Loại phòng không tồn tại hoặc đã ngừng dùng.");
  }

  const validCats = await prisma.assetCategory.count({
    where: {
      organizationId: user.organizationId,
      id: { in: Array.from(uniqueCategoryIds) },
      isActive: true,
    },
  });
  if (validCats !== uniqueCategoryIds.size) {
    throw new Error("Có loại tài sản không hợp lệ hoặc đã ngừng dùng.");
  }

  return prisma.$transaction(async (tx) => {
    if (!input.id) {
      const created = await tx.roomTemplate.create({
        data: {
          organizationId: user.organizationId,
          roomTypeId: input.roomTypeId,
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          isActive: input.isActive,
          items: {
            create: input.items.map((item) => ({
              categoryId: item.categoryId,
              defaultQuantity: item.defaultQuantity,
              isEstimated: item.isEstimated,
            })),
          },
        },
        include: { items: true },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_ROOM_TEMPLATE",
          entityType: "ROOM_TEMPLATE",
          entityId: created.id,
          afterData: created,
        },
        tx
      );
      return created;
    }

    const existing = await tx.roomTemplate.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
      include: { items: true },
    });
    if (!existing) {
      throw new Error("Mẫu phòng không tồn tại.");
    }

    await tx.roomTemplateItem.deleteMany({
      where: { templateId: existing.id, organizationId: user.organizationId },
    });

    const updated = await tx.roomTemplate.update({
      where: { id: existing.id },
      data: {
        roomTypeId: input.roomTypeId,
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        isActive: input.isActive,
        items: {
          create: input.items.map((item) => ({
            categoryId: item.categoryId,
            defaultQuantity: item.defaultQuantity,
            isEstimated: item.isEstimated,
          })),
        },
      },
      include: { items: true },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ROOM_TEMPLATE",
        entityType: "ROOM_TEMPLATE",
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );
    return updated;
  });
}
