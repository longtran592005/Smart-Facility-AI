import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Các trạng thái vị trí bị coi là ẩn/ngừng dùng.
 * Nhánh vị trí mang các trạng thái này không có hiệu lực phân quyền.
 */
export const INACTIVE_LOCATION_STATUSES = ["HIDDEN", "INACTIVE"] as const;

export interface AuthUserContext {
  id: string;
  organizationId: string;
  isActive: boolean;
}

export interface ScopePair {
  roleId: string;
  roleCode: string;
  roleName: string;
  locationId: string | null;
  locationCode: string | null;
  locationName: string | null;
  locationPath: string | null;
  locationStatus: string | null;
  permissions: string[];
}

export interface UserScopeResult {
  userId: string;
  organizationId: string;
  isActive: boolean;
  pairs: ScopePair[];
  inactiveBranchPaths: string[];
}

export interface AuthScopeStore {
  findUserScopes(
    userId: string,
    organizationId: string
  ): Promise<
    Array<{
      role: {
        id: string;
        code: string;
        name: string;
        rolePermissions: Array<{ permission: { code: string } }>;
      };
      location: {
        id: string;
        code: string;
        name: string;
        path: string;
        status: string;
        organizationId: string;
      } | null;
    }>
  >;
  findInactiveLocationPaths(organizationId: string): Promise<string[]>;
  findLocationById(
    locationId: string
  ): Promise<{ id: string; organizationId: string; path: string; status: string } | null>;
  findLocationsByFilter(where: Prisma.LocationWhereInput): Promise<
    Array<{
      id: string;
      code: string;
      name: string;
      path: string;
      status: string;
      parentId: string | null;
    }>
  >;
}

const prismaScopeStore: AuthScopeStore = {
  async findUserScopes(userId, organizationId) {
    return prisma.userScope.findMany({
      where: { userId, organizationId },
      select: {
        role: {
          select: {
            id: true,
            code: true,
            name: true,
            rolePermissions: {
              select: {
                permission: { select: { code: true } },
              },
            },
          },
        },
        location: {
          select: {
            id: true,
            code: true,
            name: true,
            path: true,
            status: true,
            organizationId: true,
          },
        },
      },
    });
  },
  async findInactiveLocationPaths(organizationId) {
    const rows = await prisma.location.findMany({
      where: {
        organizationId,
        status: { in: [...INACTIVE_LOCATION_STATUSES] },
      },
      select: { path: true },
    });
    return rows.map((r) => r.path);
  },
  async findLocationById(locationId) {
    return prisma.location.findUnique({
      where: { id: locationId },
      select: { id: true, organizationId: true, path: true, status: true },
    });
  },
  async findLocationsByFilter(where) {
    return prisma.location.findMany({
      where,
      select: {
        id: true,
        code: true,
        name: true,
        path: true,
        status: true,
        parentId: true,
      },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
  },
};

function isPathUnderAnyPrefix(path: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => path.startsWith(prefix));
}

function isInactiveStatus(status: string | null | undefined): boolean {
  return (
    status !== null &&
    status !== undefined &&
    (INACTIVE_LOCATION_STATUSES as readonly string[]).includes(status)
  );
}

/**
 * Lấy danh sách các cặp (vai trò × phạm vi) còn hiệu lực của người dùng.
 * - Tài khoản isActive = false => trả về danh sách rỗng.
 * - Phạm vi gán ở node bị ẩn/ngừng dùng (hoặc nằm dưới node cha bị ẩn/ngừng dùng) bị loại bỏ.
 */
export async function getUserScope(
  user: AuthUserContext,
  store: AuthScopeStore = prismaScopeStore
): Promise<UserScopeResult> {
  if (!user.isActive) {
    return {
      userId: user.id,
      organizationId: user.organizationId,
      isActive: false,
      pairs: [],
      inactiveBranchPaths: [],
    };
  }

  const [rawScopes, inactiveBranchPaths] = await Promise.all([
    store.findUserScopes(user.id, user.organizationId),
    store.findInactiveLocationPaths(user.organizationId),
  ]);

  const pairs: ScopePair[] = [];

  for (const item of rawScopes) {
    if (item.location) {
      if (item.location.organizationId !== user.organizationId) {
        continue;
      }
      if (
        isInactiveStatus(item.location.status) ||
        isPathUnderAnyPrefix(item.location.path, inactiveBranchPaths)
      ) {
        continue;
      }
    }

    pairs.push({
      roleId: item.role.id,
      roleCode: item.role.code,
      roleName: item.role.name,
      locationId: item.location?.id ?? null,
      locationCode: item.location?.code ?? null,
      locationName: item.location?.name ?? null,
      locationPath: item.location?.path ?? null,
      locationStatus: item.location?.status ?? null,
      permissions: item.role.rolePermissions.map((rp) => rp.permission.code),
    });
  }

  return {
    userId: user.id,
    organizationId: user.organizationId,
    isActive: true,
    pairs,
    inactiveBranchPaths,
  };
}

/**
 * Tạo điều kiện lọc Prisma cho bảng `locations` theo phạm vi của người dùng.
 * - Tài khoản khóa hoặc không có cặp vai trò×phạm vi nào => `{ id: { in: [] } }` (không khớp bản ghi nào).
 * - Luôn giới hạn theo `organizationId` và loại trừ các nhánh bị ẩn/ngừng dùng.
 */
export async function scopedLocationFilter(
  user: AuthUserContext,
  storeOrScope: AuthScopeStore | UserScopeResult = prismaScopeStore
): Promise<Prisma.LocationWhereInput> {
  const scope =
    "pairs" in storeOrScope
      ? storeOrScope
      : await getUserScope(user, storeOrScope);

  if (!scope.isActive || scope.pairs.length === 0) {
    return { id: { in: [] } };
  }

  const inactiveExclusions: Prisma.LocationWhereInput[] = scope.inactiveBranchPaths.map(
    (prefix) => ({
      NOT: { path: { startsWith: prefix } },
    })
  );

  const hasOrgWideScope = scope.pairs.some((pair) => pair.locationId === null);

  if (hasOrgWideScope) {
    return {
      organizationId: scope.organizationId,
      status: { notIn: [...INACTIVE_LOCATION_STATUSES] },
      ...(inactiveExclusions.length > 0 ? { AND: inactiveExclusions } : {}),
    };
  }

  const pathPrefixes = Array.from(
    new Set(
      scope.pairs
        .map((pair) => pair.locationPath)
        .filter((p): p is string => Boolean(p))
    )
  );

  if (pathPrefixes.length === 0) {
    return { id: { in: [] } };
  }

  return {
    organizationId: scope.organizationId,
    status: { notIn: [...INACTIVE_LOCATION_STATUSES] },
    OR: pathPrefixes.map((prefix) => ({ path: { startsWith: prefix } })),
    ...(inactiveExclusions.length > 0 ? { AND: inactiveExclusions } : {}),
  };
}

/**
 * Kiểm tra quyền `permission` tại `locationId` (hoặc phạm vi toàn tổ chức nếu `locationId === null`).
 * - Mặc định từ chối (deny by default).
 * - Không gộp chéo quyền của cặp (role, scope) này với phạm vi của cặp (role, scope) khác.
 */
export async function can(
  user: AuthUserContext,
  permission: string,
  locationId: string | null,
  store: AuthScopeStore = prismaScopeStore
): Promise<boolean> {
  if (!user.isActive) {
    return false;
  }

  const scope = await getUserScope(user, store);
  if (scope.pairs.length === 0) {
    return false;
  }

  if (locationId === null) {
    return scope.pairs.some(
      (pair) => pair.locationId === null && pair.permissions.includes(permission)
    );
  }

  const target = await store.findLocationById(locationId);
  if (!target || target.organizationId !== user.organizationId) {
    return false;
  }

  if (
    isInactiveStatus(target.status) ||
    isPathUnderAnyPrefix(target.path, scope.inactiveBranchPaths)
  ) {
    return false;
  }

  return scope.pairs.some((pair) => {
    if (!pair.permissions.includes(permission)) {
      return false;
    }
    if (pair.locationId === null) {
      return true;
    }
    return pair.locationPath !== null && target.path.startsWith(pair.locationPath);
  });
}

/**
 * Lấy danh sách node vị trí hợp lệ cho bộ chọn phạm vi trên Topbar.
 * Chỉ trả về các node đang hoạt động và nằm trong phạm vi của người dùng.
 */
export async function getAccessibleLocationsForSelector(
  user: AuthUserContext,
  store: AuthScopeStore = prismaScopeStore
) {
  const filter = await scopedLocationFilter(user, store);
  return store.findLocationsByFilter(filter);
}
