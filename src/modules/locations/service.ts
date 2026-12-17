import { randomUUID } from "node:crypto";
import { ENTITY_TYPE } from "@/lib/constants";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedLocationFilter,
  type AuthScopeStore,
  type AuthUserContext,
} from "@/modules/auth/service";
import { generatePublicToken } from "@/modules/qr/service";
import type {
  CreateLocationInput,
  ReparentLocationInput,
  UpdateLocationInput,
} from "./schema";

/**
 * Chuẩn hóa đường dẫn cây vị trí (materialized path) luôn có "/" ở đầu và cuối.
 */
export function buildLocationPath(parentPath: string | null, nodeId: string): string {
  const cleanId = nodeId.replace(/^\/+|\/+$/g, "");
  if (!parentPath) {
    return `/${cleanId}/`;
  }
  const normalizedParent = parentPath.endsWith("/") ? parentPath : `${parentPath}/`;
  return `${normalizedParent}${cleanId}/`;
}

export async function assertValidLocationStatus(
  organizationId: string,
  statusCode: string
): Promise<void> {
  const found = await prisma.systemStatus.findFirst({
    where: {
      organizationId,
      entityType: ENTITY_TYPE.LOCATION,
      code: statusCode,
      isActive: true,
    },
    select: { id: true },
  });

  if (!found) {
    throw new Error(`Trạng thái "${statusCode}" không tồn tại hoặc đã ngừng sử dụng.`);
  }
}

export async function listLocationTree(
  user: AuthUserContext,
  options?: { selectedLocationPath?: string | null }
) {
  const hasRead =
    (await can(user, "location.read", null)) ||
    (await scopedLocationFilter(user, undefined, { includeHiddenForManage: true }).then(
      (f) => !("id" in f && f.id && typeof f.id === "object" && "in" in f.id)
    ));

  if (!hasRead) {
    return [];
  }

  // Chỉ màn hình quản lý cây vị trí mới dùng includeHiddenForManage = true
  const scopeFilter = await scopedLocationFilter(user, undefined, {
    includeHiddenForManage: true,
  });

  const where = options?.selectedLocationPath
    ? {
        AND: [
          scopeFilter,
          { organizationId: user.organizationId },
          { path: { startsWith: options.selectedLocationPath } },
        ],
      }
    : scopeFilter;

  return prisma.location.findMany({
    where,
    include: {
      locationType: { select: { id: true, code: true, name: true, levelOrder: true } },
      roomType: { select: { id: true, code: true, name: true } },
    },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}

export async function createLocation(user: AuthUserContext, input: CreateLocationInput) {
  const parentId = input.parentId ?? null;
  const allowed = await can(user, "location.manage", parentId);
  if (!allowed) {
    throw new Error("Bạn không có quyền tạo vị trí trong phạm vi này.");
  }

  await assertValidLocationStatus(user.organizationId, input.status);

  const locationType = await prisma.locationType.findFirst({
    where: { id: input.typeId, organizationId: user.organizationId, isActive: true },
    select: { id: true, levelOrder: true },
  });
  if (!locationType) {
    throw new Error("Loại vị trí không hợp lệ hoặc đã ngừng sử dụng.");
  }

  if (input.roomTypeId) {
    const roomType = await prisma.roomType.findFirst({
      where: { id: input.roomTypeId, organizationId: user.organizationId, isActive: true },
      select: { id: true },
    });
    if (!roomType) {
      throw new Error("Loại phòng không hợp lệ hoặc đã ngừng sử dụng.");
    }
  }

  let parentPath: string | null = null;
  if (parentId) {
    const parent = await prisma.location.findFirst({
      where: { id: parentId, organizationId: user.organizationId },
      include: { locationType: { select: { levelOrder: true } } },
    });
    if (!parent) {
      throw new Error("Vị trí cha không tồn tại trong tổ chức.");
    }
    if (locationType.levelOrder <= parent.locationType.levelOrder) {
      throw new Error("Cấp của loại vị trí con phải nhỏ hơn (nằm dưới) cấp của vị trí cha.");
    }
    parentPath = parent.path;
  }

  const duplicate = await prisma.location.findFirst({
    where: {
      organizationId: user.organizationId,
      parentId,
      code: input.code,
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error(`Mã vị trí "${input.code}" đã tồn tại dưới cùng vị trí cha.`);
  }

  const newId = `loc_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const path = buildLocationPath(parentPath, newId);

  return prisma.$transaction(async (tx) => {
    const created = await tx.location.create({
      data: {
        id: newId,
        organizationId: user.organizationId,
        parentId,
        path,
        typeId: input.typeId,
        roomTypeId: input.roomTypeId ?? null,
        code: input.code,
        name: input.name,
        sortOrder: input.sortOrder,
        status: input.status,
        needsVerification: input.needsVerification,
        publicToken: generatePublicToken(16),
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CREATE_LOCATION",
        entityType: ENTITY_TYPE.LOCATION,
        entityId: created.id,
        afterData: created,
      },
      tx
    );

    return created;
  });
}

export async function updateLocation(user: AuthUserContext, input: UpdateLocationInput) {
  const allowed = await can(user, "location.manage", input.id);
  if (!allowed) {
    throw new Error("Bạn không có quyền sửa vị trí này.");
  }

  await assertValidLocationStatus(user.organizationId, input.status);

  if (input.roomTypeId) {
    const roomType = await prisma.roomType.findFirst({
      where: { id: input.roomTypeId, organizationId: user.organizationId, isActive: true },
      select: { id: true },
    });
    if (!roomType) {
      throw new Error("Loại phòng không hợp lệ hoặc đã ngừng sử dụng.");
    }
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.location.findFirst({
      where: { id: input.id, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Vị trí không tồn tại.");
    }

    const duplicate = await tx.location.findFirst({
      where: {
        organizationId: user.organizationId,
        parentId: existing.parentId,
        code: input.code,
        id: { not: existing.id },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error(`Mã vị trí "${input.code}" đã tồn tại dưới cùng vị trí cha.`);
    }

    const updated = await tx.location.update({
      where: { id: existing.id },
      data: {
        roomTypeId: input.roomTypeId ?? null,
        code: input.code,
        name: input.name,
        sortOrder: input.sortOrder,
        status: input.status,
        needsVerification: input.needsVerification,
        publicToken: generatePublicToken(16),
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_LOCATION",
        entityType: ENTITY_TYPE.LOCATION,
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );

    return updated;
  });
}

export async function toggleLocationHidden(
  user: AuthUserContext,
  locationId: string,
  hide: boolean
) {
  const allowed = await can(user, "location.manage", locationId);
  if (!allowed) {
    throw new Error("Bạn không có quyền ẩn hoặc khôi phục vị trí này.");
  }

  const targetStatus = await prisma.systemStatus.findFirst({
    where: {
      organizationId: user.organizationId,
      entityType: ENTITY_TYPE.LOCATION,
      isActive: true,
      ...(hide ? { hidesFromScope: true } : { hidesFromScope: false, isDefault: true }),
    },
    orderBy: { sortOrder: "asc" },
    select: { code: true },
  });

  if (!targetStatus) {
    throw new Error(
      hide
        ? "Chưa cấu hình trạng thái ẩn (hides_from_scope = true) cho vị trí."
        : "Chưa cấu hình trạng thái mặc định cho vị trí."
    );
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.location.findFirst({
      where: { id: locationId, organizationId: user.organizationId },
    });
    if (!existing) {
      throw new Error("Vị trí không tồn tại.");
    }

    const updated = await tx.location.update({
      where: { id: existing.id },
      data: { status: targetStatus.code },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: hide ? "HIDE_LOCATION" : "RESTORE_LOCATION",
        entityType: ENTITY_TYPE.LOCATION,
        entityId: updated.id,
        beforeData: existing,
        afterData: updated,
      },
      tx
    );

    return updated;
  });
}

export interface ReparentNodeRecord {
  id: string;
  organizationId: string;
  parentId: string | null;
  path: string;
  code: string;
  levelOrder: number;
  canBeRoot: boolean;
}

export interface ReparentStore {
  runInTransaction<T>(fn: (tx: ReparentTx) => Promise<T>): Promise<T>;
}

export interface ReparentTx {
  acquireOrgLock(organizationId: string): Promise<void>;
  checkCanManage(locationId: string | null, user: AuthUserContext): Promise<boolean>;
  findLocation(id: string): Promise<ReparentNodeRecord | null>;
  findSiblingByCode(
    organizationId: string,
    parentId: string | null,
    code: string,
    excludeId: string
  ): Promise<{ id: string } | null>;
  findSubtree(organizationId: string, pathPrefix: string): Promise<Array<{ id: string; path: string }>>;
  updateNodePathAndParent(id: string, parentId: string | null, path: string): Promise<void>;
  updateNodePath(id: string, path: string): Promise<void>;
  writeAudit(data: {
    organizationId: string;
    actorId: string;
    entityId: string;
    beforeData: unknown;
    afterData: unknown;
  }): Promise<void>;
}

const prismaReparentStore: ReparentStore = {
  runInTransaction(fn) {
    return prisma.$transaction(async (tx) => {
      const txScopeStore = createPrismaScopeStore(tx);
      const adapter: ReparentTx = {
        async acquireOrgLock(organizationId) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reparent:${organizationId}`}))`;
        },
        async checkCanManage(locationId, user) {
          return can(user, "location.manage", locationId, txScopeStore);
        },
        async findLocation(id) {
          const row = await tx.location.findUnique({
            where: { id },
            include: { locationType: { select: { levelOrder: true, canBeRoot: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            organizationId: row.organizationId,
            parentId: row.parentId,
            path: row.path,
            code: row.code,
            levelOrder: row.locationType.levelOrder,
            canBeRoot: row.locationType.canBeRoot,
          };
        },
        async findSiblingByCode(organizationId, parentId, code, excludeId) {
          return tx.location.findFirst({
            where: { organizationId, parentId, code, id: { not: excludeId } },
            select: { id: true },
          });
        },
        async findSubtree(organizationId, pathPrefix) {
          return tx.location.findMany({
            where: { organizationId, path: { startsWith: pathPrefix } },
            select: { id: true, path: true },
            orderBy: { path: "asc" },
          });
        },
        async updateNodePathAndParent(id, parentId, path) {
          await tx.location.update({
            where: { id },
            data: { parentId, path },
          });
        },
        async updateNodePath(id, path) {
          await tx.location.update({
            where: { id },
            data: { path },
          });
        },
        async writeAudit(data) {
          await recordAuditLog(
            {
              organizationId: data.organizationId,
              actorId: data.actorId,
              action: "REPARENT_LOCATION",
              entityType: ENTITY_TYPE.LOCATION,
              entityId: data.entityId,
              beforeData: data.beforeData,
              afterData: data.afterData,
            },
            tx
          );
        },
      };
      return fn(adapter);
    });
  },
};

/**
 * Chuyển một node vị trí sang cha mới trong một transaction duy nhất:
 * - Kiểm tra quyền `location.manage` ở cả node nguồn và node cha đích.
 * - Chặn chuyển vào chính nó, vào node con của nó, khác tổ chức hoặc trùng mã anh em.
 * - Cập nhật lại `path` cho node và toàn bộ cây con giữ nguyên hậu tố tương đối.
 */
export async function reparentLocation(
  user: AuthUserContext,
  input: ReparentLocationInput,
  deps?: { authStore?: AuthScopeStore; reparentStore?: ReparentStore }
): Promise<{ oldPath: string; newPath: string; updatedCount: number }> {
  const store = deps?.reparentStore ?? prismaReparentStore;

  return store.runInTransaction(async (tx) => {
    // Khóa tư vấn theo tổ chức để tuần tự hóa thao tác reparent trước khi đọc & kiểm tra quyền
    await tx.acquireOrgLock(user.organizationId);

    // Kiểm tra quyền can() bên trong transaction sau khi đã giữ khóa
    const canManageSource = deps?.authStore
      ? await can(user, "location.manage", input.locationId, deps.authStore)
      : await tx.checkCanManage(input.locationId, user);
    const canManageTarget = deps?.authStore
      ? await can(user, "location.manage", input.newParentId, deps.authStore)
      : await tx.checkCanManage(input.newParentId, user);

    if (!canManageSource || !canManageTarget) {
      throw new Error("Bạn không có quyền chuyển vị trí sang phạm vi đích này.");
    }

    const node = await tx.findLocation(input.locationId);
    if (!node || node.organizationId !== user.organizationId) {
      throw new Error("Vị trí cần chuyển không tồn tại trong tổ chức.");
    }

    if (input.newParentId === node.id) {
      throw new Error("Không thể chuyển một vị trí vào chính nó.");
    }

    let newParentPath: string | null = null;
    if (input.newParentId === null) {
      if (!node.canBeRoot) {
        throw new Error("Loại vị trí này không được phép đặt ở cấp gốc.");
      }
    } else {
      const newParent = await tx.findLocation(input.newParentId);
      if (!newParent || newParent.organizationId !== user.organizationId) {
        throw new Error("Vị trí cha mới không tồn tại trong cùng tổ chức.");
      }
      if (newParent.path.startsWith(node.path)) {
        throw new Error("Không thể chuyển vị trí vào bên trong nhánh con của chính nó.");
      }
      if (node.levelOrder <= newParent.levelOrder) {
        throw new Error("Cấp của vị trí con phải nằm dưới cấp của vị trí cha mới.");
      }
      newParentPath = newParent.path;
    }

    const duplicate = await tx.findSiblingByCode(
      user.organizationId,
      input.newParentId,
      node.code,
      node.id
    );
    if (duplicate) {
      throw new Error(`Mã vị trí "${node.code}" đã tồn tại ở vị trí cha mới.`);
    }

    const oldPath = node.path;
    const newPath = buildLocationPath(newParentPath, node.id);

    if (oldPath === newPath && node.parentId === input.newParentId) {
      return { oldPath, newPath, updatedCount: 0 };
    }

    const subtree = await tx.findSubtree(user.organizationId, oldPath);
    for (const item of subtree) {
      const suffix = item.path.slice(oldPath.length);
      const updatedPath = `${newPath}${suffix}`;
      if (item.id === node.id) {
        await tx.updateNodePathAndParent(item.id, input.newParentId, updatedPath);
      } else {
        await tx.updateNodePath(item.id, updatedPath);
      }
    }

    await tx.writeAudit({
      organizationId: user.organizationId,
      actorId: user.id,
      entityId: node.id,
      beforeData: { parentId: node.parentId, path: oldPath },
      afterData: { parentId: input.newParentId, path: newPath, affectedNodes: subtree.length },
    });

    return { oldPath, newPath, updatedCount: subtree.length };
  });
}
