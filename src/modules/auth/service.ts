import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { ENTITY_TYPE } from "@/lib/constants";
import { prisma } from "@/lib/db";

export const LOCATION_MANAGE_PERMISSION = "location.manage";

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
  hiddenStatusCodes: string[];
  hiddenBranchPaths: string[];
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
  findHiddenStatusCodes(organizationId: string): Promise<string[]>;
  findHiddenLocationPaths(organizationId: string, hiddenStatusCodes: string[]): Promise<string[]>;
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

export function createPrismaScopeStore(
  db: Prisma.TransactionClient | typeof prisma = prisma
): AuthScopeStore {
  return {
    async findUserScopes(userId, organizationId) {
      return db.userScope.findMany({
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
    async findHiddenStatusCodes(organizationId) {
      const rows = await db.systemStatus.findMany({
        where: {
          organizationId,
          entityType: ENTITY_TYPE.LOCATION,
          hidesFromScope: true,
          isActive: true,
        },
        select: { code: true },
      });
      return rows.map((r) => r.code);
    },
    async findHiddenLocationPaths(organizationId, hiddenStatusCodes) {
      if (hiddenStatusCodes.length === 0) {
        return [];
      }
      const rows = await db.location.findMany({
        where: {
          organizationId,
          status: { in: hiddenStatusCodes },
        },
        select: { path: true },
      });
      return rows.map((r) => r.path);
    },
    async findLocationById(locationId) {
      return db.location.findUnique({
        where: { id: locationId },
        select: { id: true, organizationId: true, path: true, status: true },
      });
    },
    async findLocationsByFilter(where) {
      return db.location.findMany({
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
}

const prismaScopeStore: AuthScopeStore = createPrismaScopeStore(prisma);

function isPathUnderAnyPrefix(path: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => path.startsWith(prefix));
}

async function computeUserScope(
  user: AuthUserContext,
  store: AuthScopeStore
): Promise<UserScopeResult> {
  if (!user.isActive) {
    return {
      userId: user.id,
      organizationId: user.organizationId,
      isActive: false,
      pairs: [],
      hiddenStatusCodes: [],
      hiddenBranchPaths: [],
    };
  }

  const [rawScopes, hiddenStatusCodes] = await Promise.all([
    store.findUserScopes(user.id, user.organizationId),
    store.findHiddenStatusCodes(user.organizationId),
  ]);

  const hiddenBranchPaths = await store.findHiddenLocationPaths(
    user.organizationId,
    hiddenStatusCodes
  );

  const pairs: ScopePair[] = [];

  for (const item of rawScopes) {
    if (item.location) {
      if (item.location.organizationId !== user.organizationId) {
        continue;
      }
      if (
        hiddenStatusCodes.includes(item.location.status) ||
        isPathUnderAnyPrefix(item.location.path, hiddenBranchPaths)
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
    hiddenStatusCodes,
    hiddenBranchPaths,
  };
}

// Cache theo vòng đời một request React/Next.js để tránh truy vấn lặp DB giữa layout, page và can()
const getUserScopeCached = cache(
  async (userId: string, organizationId: string, isActive: boolean): Promise<UserScopeResult> => {
    return computeUserScope({ id: userId, organizationId, isActive }, prismaScopeStore);
  }
);

/**
 * Lấy danh sách các cặp (vai trò × phạm vi) còn hiệu lực của người dùng.
 * Trong cùng một request server, kết quả mặc định được cache qua React cache().
 */
export async function getUserScope(
  user: AuthUserContext,
  store?: AuthScopeStore
): Promise<UserScopeResult> {
  if (store) {
    return computeUserScope(user, store);
  }
  return getUserScopeCached(user.id, user.organizationId, user.isActive);
}

/**
 * Tính lại phạm vi trực tiếp từ DB (bỏ qua React cache), dùng sau khi Server Action
 * thay đổi quyền (user_scopes, role_permissions) hoặc trạng thái vị trí.
 */
export async function getUserScopeFresh(user: AuthUserContext): Promise<UserScopeResult> {
  return computeUserScope(user, prismaScopeStore);
}

export interface ScopedLocationFilterOptions {
  includeHiddenForManage?: boolean;
}

/**
 * Tạo điều kiện lọc Prisma cho bảng `locations` theo phạm vi của người dùng.
 * - Tài khoản khóa hoặc không có cặp vai trò×phạm vi nào => `{ id: { in: [] } }`.
 * - Mặc định loại trừ các trạng thái có `hides_from_scope = true` và toàn bộ nhánh con của chúng.
 * - Nếu `includeHiddenForManage = true`, các nhánh thuộc phạm vi có quyền `location.manage` vẫn thấy được node ẩn để bật lại.
 */
export async function scopedLocationFilter(
  user: AuthUserContext,
  storeOrScope?: AuthScopeStore | UserScopeResult,
  options?: ScopedLocationFilterOptions
): Promise<Prisma.LocationWhereInput> {
  const scope =
    storeOrScope && "pairs" in storeOrScope
      ? storeOrScope
      : await getUserScope(user, storeOrScope);

  if (!scope.isActive || scope.pairs.length === 0) {
    return { id: { in: [] } };
  }

  const hiddenExclusions: Prisma.LocationWhereInput[] = scope.hiddenBranchPaths.map((prefix) => ({
    NOT: { path: { startsWith: prefix } },
  }));

  const statusExclusion: Prisma.LocationWhereInput =
    scope.hiddenStatusCodes.length > 0
      ? { status: { notIn: scope.hiddenStatusCodes } }
      : {};

  const buildActiveScopeClause = (prefix: string | null): Prisma.LocationWhereInput => ({
    organizationId: scope.organizationId,
    ...statusExclusion,
    ...(prefix ? { path: { startsWith: prefix } } : {}),
    ...(hiddenExclusions.length > 0 ? { AND: hiddenExclusions } : {}),
  });

  if (options?.includeHiddenForManage) {
    const managePairs = scope.pairs.filter((pair) =>
      pair.permissions.includes(LOCATION_MANAGE_PERMISSION)
    );
    const nonManagePairs = scope.pairs.filter(
      (pair) => !pair.permissions.includes(LOCATION_MANAGE_PERMISSION)
    );

    const clauses: Prisma.LocationWhereInput[] = [];

    for (const pair of managePairs) {
      clauses.push({
        organizationId: scope.organizationId,
        ...(pair.locationPath ? { path: { startsWith: pair.locationPath } } : {}),
      });
    }

    if (nonManagePairs.some((p) => p.locationId === null)) {
      clauses.push(buildActiveScopeClause(null));
    } else {
      for (const pair of nonManagePairs) {
        if (pair.locationPath) {
          clauses.push(buildActiveScopeClause(pair.locationPath));
        }
      }
    }

    if (clauses.length === 0) {
      return { id: { in: [] } };
    }

    return clauses.length === 1 ? clauses[0] : { OR: clauses };
  }

  const hasOrgWideScope = scope.pairs.some((pair) => pair.locationId === null);
  if (hasOrgWideScope) {
    return buildActiveScopeClause(null);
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
    ...statusExclusion,
    OR: pathPrefixes.map((prefix) => ({ path: { startsWith: prefix } })),
    ...(hiddenExclusions.length > 0 ? { AND: hiddenExclusions } : {}),
  };
}

/**
 * Kiểm tra quyền `permission` tại `locationId` (hoặc phạm vi toàn tổ chức nếu `locationId === null`).
 * - Dùng lại `getUserScope(user)` (đã được cache theo request khi dùng store mặc định).
 * - Không gộp chéo quyền của cặp (role, scope) này với phạm vi của cặp (role, scope) khác.
 * - Với node bị ẩn/thuộc nhánh bị ẩn: chỉ cho phép khi `permission === "location.manage"` và có cặp hợp lệ bao phủ node đó.
 */
export async function can(
  user: AuthUserContext,
  permission: string,
  locationId: string | null,
  store?: AuthScopeStore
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

  const target = await (store ?? prismaScopeStore).findLocationById(locationId);
  if (!target || target.organizationId !== user.organizationId) {
    return false;
  }

  const isTargetHidden =
    scope.hiddenStatusCodes.includes(target.status) ||
    isPathUnderAnyPrefix(target.path, scope.hiddenBranchPaths);

  if (isTargetHidden && permission !== LOCATION_MANAGE_PERMISSION) {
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
 * Tạo điều kiện lọc Prisma cho bảng `assets` (tài sản định danh) theo phạm vi vị trí của người dùng.
 */
export async function scopedAssetFilter(
  user: AuthUserContext,
  storeOrScope?: AuthScopeStore | UserScopeResult
): Promise<Prisma.AssetWhereInput> {
  const scope =
    storeOrScope && "pairs" in storeOrScope
      ? storeOrScope
      : await getUserScope(user, storeOrScope);

  if (!scope.isActive || scope.pairs.length === 0) {
    return { id: { in: [] } };
  }

  const locationFilter = await scopedLocationFilter(user, scope);
  return {
    organizationId: scope.organizationId,
    location: locationFilter,
  };
}

/**
 * Tạo điều kiện lọc Prisma cho bảng `asset_stocks` (tài sản số lượng) theo phạm vi vị trí của người dùng.
 */
export async function scopedStockFilter(
  user: AuthUserContext,
  storeOrScope?: AuthScopeStore | UserScopeResult
): Promise<Prisma.AssetStockWhereInput> {
  const scope =
    storeOrScope && "pairs" in storeOrScope
      ? storeOrScope
      : await getUserScope(user, storeOrScope);

  if (!scope.isActive || scope.pairs.length === 0) {
    return { id: { in: [] } };
  }

  const locationFilter = await scopedLocationFilter(user, scope);
  return {
    organizationId: scope.organizationId,
    location: locationFilter,
  };
}

/**
 * Lấy danh sách node vị trí hợp lệ cho bộ chọn phạm vi trên Topbar.
 * Chỉ trả về các node đang hoạt động và nằm trong phạm vi của người dùng.
 */
export async function getAccessibleLocationsForSelector(
  user: AuthUserContext,
  store?: AuthScopeStore
) {
  const filter = await scopedLocationFilter(user, store);
  return (store ?? prismaScopeStore).findLocationsByFilter(filter);
}
