import type { Prisma } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { SYSTEM_ROLE_CODES } from "@/lib/permissions";
import type {
  AssignUserScopeInput,
  CreateManagedUserInput,
  CreateRoleInput,
  UpdateRolePermissionsInput,
} from "./schema";
import {
  can,
  getUserScope,
  getUserScopeFresh,
  type AuthScopeStore,
  type AuthUserContext,
} from "./service";

export interface PrivilegeEscalationInput {
  actor: AuthUserContext;
  targetUserId: string;
  targetLocationId: string | null;
  targetRolePermissions: string[];
}

export interface EscalationCheckDeps {
  authStore?: AuthScopeStore;
  findTargetUser?: (
    userId: string
  ) => Promise<{ id: string; organizationId: string } | null>;
}

/**
 * Kiểm tra chống leo thang đặc quyền khi gán cặp (vai trò × phạm vi):
 * 1. Kiểm tra người dùng đích tồn tại và thuộc cùng tổ chức với actor.
 * 2. Không cho phép tự gán/nâng quyền cho chính mình.
 * 3. Người gán phải có quyền `scope.manage` tại đúng phạm vi đích `targetLocationId`.
 * 4. Nếu node đích đang bị ẩn (`hides_from_scope`), từ chối trừ khi actor có `location.manage`.
 * 5. Tập quyền của vai trò được gán không được vượt quá tập quyền của actor tại phạm vi đích đó.
 */
export async function assertNoPrivilegeEscalation(
  input: PrivilegeEscalationInput,
  deps?: EscalationCheckDeps
): Promise<void> {
  const { actor, targetUserId, targetLocationId, targetRolePermissions } = input;
  const authStore = deps?.authStore;

  const targetUser = deps?.findTargetUser
    ? await deps.findTargetUser(targetUserId)
    : await prisma.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, organizationId: true },
      });

  if (!targetUser || targetUser.organizationId !== actor.organizationId) {
    throw new Error("Người dùng đích không tồn tại trong cùng tổ chức.");
  }

  if (actor.id === targetUserId) {
    throw new Error("Không được tự gán hoặc nâng quyền cho chính mình.");
  }

  const actorScope = await getUserScope(actor, authStore);
  let targetLocationPath: string | null = null;

  if (targetLocationId !== null) {
    const targetLoc = authStore
      ? await authStore.findLocationById(targetLocationId)
      : await prisma.location.findUnique({
          where: { id: targetLocationId },
          select: { id: true, organizationId: true, path: true, status: true },
        });

    if (!targetLoc || targetLoc.organizationId !== actor.organizationId) {
      throw new Error("Phạm vi vị trí được chọn không tồn tại trong cùng tổ chức.");
    }

    const isTargetHidden =
      actorScope.hiddenStatusCodes.includes(targetLoc.status) ||
      actorScope.hiddenBranchPaths.some((prefix) => targetLoc.path.startsWith(prefix));

    if (isTargetHidden) {
      const canManageHidden = await can(actor, "location.manage", targetLocationId, authStore);
      if (!canManageHidden) {
        throw new Error("Vị trí đích đang bị ẩn, bạn không có quyền quản lý vị trí này.");
      }
    }

    targetLocationPath = targetLoc.path;
  }

  const canManageScope = await can(actor, "scope.manage", targetLocationId, authStore);
  if (!canManageScope) {
    throw new Error("Bạn không có quyền phân công phạm vi tại vị trí này.");
  }

  // Chỉ thu thập quyền từ các cặp của actor thực sự bao phủ targetLocationId
  const actorPermissionsAtTarget = new Set<string>();
  for (const pair of actorScope.pairs) {
    if (pair.locationId === null) {
      for (const p of pair.permissions) actorPermissionsAtTarget.add(p);
      continue;
    }
    if (
      targetLocationPath !== null &&
      pair.locationPath !== null &&
      targetLocationPath.startsWith(pair.locationPath)
    ) {
      for (const p of pair.permissions) actorPermissionsAtTarget.add(p);
    }
  }

  const exceeding = targetRolePermissions.filter((perm) => !actorPermissionsAtTarget.has(perm));
  if (exceeding.length > 0) {
    throw new Error(
      `Không thể gán vai trò có quyền vượt quá quyền của bạn (${exceeding.join(", ")}).`
    );
  }
}

export interface LastAdminCheckStore {
  countOtherActiveOrgWideAdmins(organizationId: string, excludeUserId: string): Promise<number>;
}

export function createPrismaLastAdminStore(
  db: Prisma.TransactionClient | typeof prisma = prisma
): LastAdminCheckStore {
  return {
    async countOtherActiveOrgWideAdmins(organizationId: string, excludeUserId: string) {
      return db.userScope.count({
        where: {
          organizationId,
          locationId: null,
          userId: { not: excludeUserId },
          role: { code: SYSTEM_ROLE_CODES.ADMIN },
          user: { isActive: true },
        },
      });
    },
  };
}

/**
 * Khóa tư vấn theo tổ chức để tuần tự hóa các thao tác có thể làm giảm số lượng ADMIN,
 * tránh tình trạng 2 quản trị viên vô hiệu hóa hoặc gỡ quyền lẫn nhau đồng thời.
 */
async function acquireAdminGuardLock(
  tx: Prisma.TransactionClient,
  organizationId: string
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`admin-guard:${organizationId}`}))`;
}

/**
 * Bảo vệ quản trị viên cuối cùng:
 * Không cho phép vô hiệu hóa hoặc gỡ vai trò ADMIN toàn tổ chức của người dùng cuối cùng.
 */
export async function assertNotLastAdmin(
  organizationId: string,
  targetUserId: string,
  store: LastAdminCheckStore = createPrismaLastAdminStore()
): Promise<void> {
  const otherAdmins = await store.countOtherActiveOrgWideAdmins(organizationId, targetUserId);
  if (otherAdmins < 1) {
    throw new Error(
      "Không thể thực hiện vì đây là quản trị viên toàn tổ chức cuối cùng đang hoạt động."
    );
  }
}

export async function listRolesAndPermissions(user: AuthUserContext) {
  const allowed = await can(user, "role.manage", null);
  if (!allowed) {
    return { roles: [], permissions: [], canManage: false };
  }

  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({
      where: { organizationId: user.organizationId },
      include: {
        rolePermissions: {
          include: { permission: { select: { id: true, code: true, name: true, module: true } } },
        },
      },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    }),
    prisma.permission.findMany({
      orderBy: [{ module: "asc" }, { code: "asc" }],
    }),
  ]);

  return { roles, permissions, canManage: true };
}

export async function createRole(user: AuthUserContext, input: CreateRoleInput) {
  const allowed = await can(user, "role.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền tạo vai trò.");
  }

  const permissions = await prisma.permission.findMany({
    where: { code: { in: input.permissionCodes } },
    select: { id: true, code: true },
  });

  return prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        organizationId: user.organizationId,
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        isSystem: false,
      },
    });

    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({
          organizationId: user.organizationId,
          roleId: role.id,
          permissionId: p.id,
        })),
      });
    }

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CREATE_ROLE",
        entityType: "ROLE",
        entityId: role.id,
        afterData: { ...role, permissionCodes: permissions.map((p) => p.code) },
      },
      tx
    );

    return role;
  });
}

export async function updateRolePermissions(
  user: AuthUserContext,
  input: UpdateRolePermissionsInput
) {
  const allowed = await can(user, "role.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền sửa vai trò.");
  }

  return prisma.$transaction(async (tx) => {
    await acquireAdminGuardLock(tx, user.organizationId);

    const role = await tx.role.findFirst({
      where: { id: input.roleId, organizationId: user.organizationId },
      include: {
        rolePermissions: { include: { permission: { select: { code: true } } } },
      },
    });

    if (!role) {
      throw new Error("Vai trò không tồn tại.");
    }
    if (role.isSystem || role.code === SYSTEM_ROLE_CODES.ADMIN) {
      throw new Error("Không được chỉnh sửa hoặc xóa vai trò hệ thống.");
    }

    const permissions = await tx.permission.findMany({
      where: { code: { in: input.permissionCodes } },
      select: { id: true, code: true },
    });

    const updated = await tx.role.update({
      where: { id: role.id },
      data: {
        name: input.name,
        description: input.description ?? null,
      },
    });

    await tx.rolePermission.deleteMany({
      where: { roleId: role.id, organizationId: user.organizationId },
    });

    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({
          organizationId: user.organizationId,
          roleId: role.id,
          permissionId: p.id,
        })),
      });
    }

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ROLE_PERMISSIONS",
        entityType: "ROLE",
        entityId: role.id,
        beforeData: {
          name: role.name,
          permissionCodes: role.rolePermissions.map((rp) => rp.permission.code),
        },
        afterData: {
          name: updated.name,
          permissionCodes: permissions.map((p) => p.code),
        },
      },
      tx
    );

    return updated;
  });
}

export async function listUsersAndScopes(user: AuthUserContext) {
  const [canManageUsers, canManageScopes] = await Promise.all([
    can(user, "user.manage", null),
    can(user, "scope.manage", null),
  ]);

  const userScopeInfo = await getUserScope(user);
  const hasAnyScopeManage =
    canManageScopes || userScopeInfo.pairs.some((p) => p.permissions.includes("scope.manage"));

  if (!canManageUsers && !hasAnyScopeManage) {
    return {
      users: [],
      roles: [],
      locations: [],
      canManageUsers: false,
      canManageScopes: false,
    };
  }

  const [users, roles, locations] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId: user.organizationId },
      select: {
        id: true,
        email: true,
        name: true,
        isActive: true,
        mustChangePassword: true,
        userScopes: {
          include: {
            role: { select: { id: true, code: true, name: true } },
            location: { select: { id: true, code: true, name: true, path: true } },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.role.findMany({
      where: { organizationId: user.organizationId },
      select: { id: true, code: true, name: true, isSystem: true },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({
      where: { organizationId: user.organizationId },
      select: { id: true, code: true, name: true, path: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    }),
  ]);

  return {
    users,
    roles,
    locations,
    canManageUsers,
    canManageScopes: hasAnyScopeManage,
  };
}

export async function createManagedUser(user: AuthUserContext, input: CreateManagedUserInput) {
  const allowed = await can(user, "user.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền tạo tài khoản người dùng.");
  }

  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    throw new Error(`Email "${input.email}" đã tồn tại trong hệ thống.`);
  }

  const hashedPassword = await hashPassword(input.temporaryPassword);

  return prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        organizationId: user.organizationId,
        email: input.email,
        name: input.name,
        emailVerified: true,
        isActive: true,
        mustChangePassword: true,
      },
      select: {
        id: true,
        organizationId: true,
        email: true,
        name: true,
        isActive: true,
        mustChangePassword: true,
      },
    });

    await tx.account.create({
      data: {
        accountId: created.id,
        providerId: "credential",
        userId: created.id,
        password: hashedPassword,
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CREATE_USER",
        entityType: "USER",
        entityId: created.id,
        afterData: {
          id: created.id,
          name: created.name,
          isActive: created.isActive,
          mustChangePassword: created.mustChangePassword,
        },
      },
      tx
    );

    return created;
  });
}

export async function setUserActive(
  user: AuthUserContext,
  targetUserId: string,
  isActive: boolean
) {
  const allowed = await can(user, "user.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền thay đổi trạng thái tài khoản.");
  }

  if (user.id === targetUserId && !isActive) {
    throw new Error("Không thể tự vô hiệu hóa tài khoản của chính mình.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await acquireAdminGuardLock(tx, user.organizationId);

    const target = await tx.user.findFirst({
      where: { id: targetUserId, organizationId: user.organizationId },
      include: {
        userScopes: {
          include: { role: { select: { code: true } } },
        },
      },
    });
    if (!target) {
      throw new Error("Người dùng không tồn tại.");
    }

    if (!isActive) {
      const hasOrgWideAdmin = target.userScopes.some(
        (s) => s.locationId === null && s.role.code === SYSTEM_ROLE_CODES.ADMIN
      );
      if (hasOrgWideAdmin) {
        await assertNotLastAdmin(
          user.organizationId,
          target.id,
          createPrismaLastAdminStore(tx)
        );
      }
    }

    const res = await tx.user.update({
      where: { id: target.id },
      data: { isActive },
      select: { id: true, name: true, isActive: true },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: isActive ? "ACTIVATE_USER" : "DEACTIVATE_USER",
        entityType: "USER",
        entityId: target.id,
        beforeData: { isActive: target.isActive },
        afterData: { isActive: res.isActive },
      },
      tx
    );

    return res;
  });

  await getUserScopeFresh({ id: targetUserId, organizationId: user.organizationId, isActive });
  return updated;
}

export async function assignUserScope(user: AuthUserContext, input: AssignUserScopeInput) {
  const targetRole = await prisma.role.findFirst({
    where: { id: input.roleId, organizationId: user.organizationId },
    include: {
      rolePermissions: { include: { permission: { select: { code: true } } } },
    },
  });

  if (!targetRole) {
    throw new Error("Vai trò không tồn tại trong tổ chức.");
  }

  await assertNoPrivilegeEscalation({
    actor: user,
    targetUserId: input.userId,
    targetLocationId: input.locationId,
    targetRolePermissions: targetRole.rolePermissions.map((rp) => rp.permission.code),
  });

  const duplicate = await prisma.userScope.findFirst({
    where: {
      organizationId: user.organizationId,
      userId: input.userId,
      roleId: targetRole.id,
      locationId: input.locationId,
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("Người dùng đã được gán cặp vai trò và phạm vi này.");
  }

  const created = await prisma.$transaction(async (tx) => {
    const scope = await tx.userScope.create({
      data: {
        organizationId: user.organizationId,
        userId: input.userId,
        roleId: targetRole.id,
        locationId: input.locationId,
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "ASSIGN_USER_SCOPE",
        entityType: "USER_SCOPE",
        entityId: scope.id,
        afterData: scope,
      },
      tx
    );

    return scope;
  });

  await getUserScopeFresh(user);
  return created;
}

export async function changeUserScopeRole(
  user: AuthUserContext,
  scopeId: string,
  newRoleId: string
) {
  const [existing, newRole] = await Promise.all([
    prisma.userScope.findFirst({
      where: { id: scopeId, organizationId: user.organizationId },
      include: { role: { select: { code: true } } },
    }),
    prisma.role.findFirst({
      where: { id: newRoleId, organizationId: user.organizationId },
      include: { rolePermissions: { include: { permission: { select: { code: true } } } } },
    }),
  ]);

  if (!existing || !newRole) {
    throw new Error("Phân công phạm vi hoặc vai trò mới không tồn tại trong tổ chức.");
  }

  await assertNoPrivilegeEscalation({
    actor: user,
    targetUserId: existing.userId,
    targetLocationId: existing.locationId,
    targetRolePermissions: newRole.rolePermissions.map((rp) => rp.permission.code),
  });

  const updated = await prisma.$transaction(async (tx) => {
    await acquireAdminGuardLock(tx, user.organizationId);

    const current = await tx.userScope.findFirst({
      where: { id: existing.id, organizationId: user.organizationId },
      include: { role: { select: { code: true } } },
    });
    if (!current) {
      throw new Error("Phân công phạm vi không tồn tại.");
    }

    if (
      current.locationId === null &&
      current.role.code === SYSTEM_ROLE_CODES.ADMIN &&
      newRole.code !== SYSTEM_ROLE_CODES.ADMIN
    ) {
      await assertNotLastAdmin(
        user.organizationId,
        current.userId,
        createPrismaLastAdminStore(tx)
      );
    }

    const res = await tx.userScope.update({
      where: { id: current.id },
      data: { roleId: newRole.id },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CHANGE_USER_SCOPE_ROLE",
        entityType: "USER_SCOPE",
        entityId: res.id,
        beforeData: { roleId: current.roleId },
        afterData: { roleId: res.roleId },
      },
      tx
    );

    return res;
  });

  await getUserScopeFresh(user);
  return updated;
}

export async function removeUserScope(user: AuthUserContext, scopeId: string) {
  const existing = await prisma.userScope.findFirst({
    where: { id: scopeId, organizationId: user.organizationId },
    include: { role: { select: { code: true } } },
  });
  if (!existing) {
    throw new Error("Phân công phạm vi không tồn tại.");
  }

  if (existing.userId === user.id) {
    throw new Error("Không được tự gỡ phạm vi quyền của chính mình.");
  }

  const allowed = await can(user, "scope.manage", existing.locationId);
  if (!allowed) {
    throw new Error("Bạn không có quyền gỡ phân công trong phạm vi này.");
  }

  await prisma.$transaction(async (tx) => {
    await acquireAdminGuardLock(tx, user.organizationId);

    const current = await tx.userScope.findFirst({
      where: { id: existing.id, organizationId: user.organizationId },
      include: { role: { select: { code: true } } },
    });
    if (!current) {
      throw new Error("Phân công phạm vi không tồn tại.");
    }

    if (current.locationId === null && current.role.code === SYSTEM_ROLE_CODES.ADMIN) {
      await assertNotLastAdmin(
        user.organizationId,
        current.userId,
        createPrismaLastAdminStore(tx)
      );
    }

    await tx.userScope.delete({
      where: { id: current.id },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "REMOVE_USER_SCOPE",
        entityType: "USER_SCOPE",
        entityId: current.id,
        beforeData: current,
      },
      tx
    );
  });

  await getUserScopeFresh(user);
}
