import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { can, type AuthUserContext } from "@/modules/auth/service";
import type { LocationTypeInput, RoomTypeInput, SystemStatusInput } from "./schema";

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
