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

/**
 * Kiểm tra chống leo thang đặc quyền khi gán cặp (vai trò × phạm vi):
 * 1. Không cho phép người dùng tự nâng/gán quyền cho chính mình.
 * 2. Người gán phải có quyền `scope.manage` tại đúng phạm vi đích `targetLocationId`.
 * 3. Tập quyền của vai trò được gán không được vượt quá tập quyền của chính người gán tại phạm vi đích đó.
 */
export async function assertNoPrivilegeEscalation(
  input: PrivilegeEscalationInput,
  authStore?: AuthScopeStore
): Promise<void> {
  const { actor, targetUserId, targetLocationId, targetRolePermissions } = input;

  if (actor.id === targetUserId) {
    throw new Error("Không được tự gán hoặc nâng quyền cho chính mình.");
  }

  const canManageScope = await can(actor, "scope.manage", targetLocationId, authStore);
  if (!canManageScope) {
    throw new Error("Bạn không có quyền phân công phạm vi tại vị trí này.");
  }

  const actorScope = await getUserScope(actor, authStore);
  let targetLocationPath: string | null = null;

  if (targetLocationId !== null) {
    if (authStore) {
      const targetLoc = await authStore.findLocationById(targetLocationId);
      if (!targetLoc || targetLoc.organizationId !== actor.organizationId) {
        throw new Error("Phạm vi vị trí được chọn không hợp lệ.");
      }
      targetLocationPath = targetLoc.path;
    } else {
      const targetLoc = await prisma.location.findFirst({
        where: { id: targetLocationId, organizationId: actor.organizationId },
        select: { path: true },
      });
      if (!targetLoc) {
        throw new Error("Phạm vi vị trí được chọn không hợp lệ.");
      }
      targetLocationPath = targetLoc.path;
    }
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

const prismaLastAdminStore: LastAdminCheckStore = {
  async countOtherActiveOrgWideAdmins(organizationId, excludeUserId) {
    return prisma.userScope.count({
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

/**
 * Bảo vệ quản trị viên cuối cùng:
 * Không cho phép vô hiệu hóa hoặc gỡ vai trò ADMIN toàn tổ chức của người dùng cuối cùng.
 */
export async function assertNotLastAdmin(
  organizationId: string,
  targetUserId: string,
  store: LastAdminCheckStore = prismaLastAdminStore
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

  const role = await prisma.role.findFirst({
    where: { id: input.roleId, organizationId: user.organizationId },
    include: {
      rolePermissions: { include: { permission: { select: { code: true } } } },
    },
  });

  if (!role) {
    throw new Error("Vai trò không tồn tại.");
  }
  if (role.isSystem) {
    throw new Error("Không được chỉnh sửa hoặc xóa vai trò hệ thống.");
  }

  const permissions = await prisma.permission.findMany({
    where: { code: { in: input.permissionCodes } },
    select: { id: true, code: true },
  });

  return prisma.$transaction(async (tx) => {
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

  const target = await prisma.user.findFirst({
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
      await assertNotLastAdmin(user.organizationId, target.id);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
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

  await getUserScopeFresh({ id: target.id, organizationId: user.organizationId, isActive });
  return updated;
}

export async function assignUserScope(user: AuthUserContext, input: AssignUserScopeInput) {
  const [targetUser, targetRole] = await Promise.all([
    prisma.user.findFirst({
      where: { id: input.userId, organizationId: user.organizationId },
      select: { id: true },
    }),
    prisma.role.findFirst({
      where: { id: input.roleId, organizationId: user.organizationId },
      include: {
        rolePermissions: { include: { permission: { select: { code: true } } } },
      },
    }),
  ]);

  if (!targetUser || !targetRole) {
    throw new Error("Người dùng hoặc vai trò không tồn tại trong tổ chức.");
  }

  await assertNoPrivilegeEscalation({
    actor: user,
    targetUserId: targetUser.id,
    targetLocationId: input.locationId,
    targetRolePermissions: targetRole.rolePermissions.map((rp) => rp.permission.code),
  });

  const duplicate = await prisma.userScope.findFirst({
    where: {
      organizationId: user.organizationId,
      userId: targetUser.id,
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
        userId: targetUser.id,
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

  if (existing.locationId === null && existing.role.code === SYSTEM_ROLE_CODES.ADMIN) {
    await assertNotLastAdmin(user.organizationId, existing.userId);
  }

  await prisma.$transaction(async (tx) => {
    await tx.userScope.delete({
      where: { id: existing.id },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "REMOVE_USER_SCOPE",
        entityType: "USER_SCOPE",
        entityId: existing.id,
        beforeData: existing,
      },
      tx
    );
  });

  await getUserScopeFresh(user);
}
