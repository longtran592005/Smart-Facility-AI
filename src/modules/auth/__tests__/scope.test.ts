import type { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ENTITY_TYPE } from "@/lib/constants";
import {
  can,
  getAccessibleLocationsForSelector,
  getUserScope,
  scopedAssetFilter,
  scopedLocationFilter,
  scopedStockFilter,
  type AuthScopeStore,
  type AuthUserContext,
} from "../service";

interface TestLocation {
  id: string;
  organizationId: string;
  parentId: string | null;
  code: string;
  name: string;
  path: string;
  status: string;
}

interface TestSystemStatus {
  organizationId: string;
  entityType: string;
  code: string;
  hidesFromScope: boolean;
  isActive: boolean;
}

interface TestRole {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  permissions: string[];
}

interface TestUserScope {
  userId: string;
  organizationId: string;
  roleId: string;
  locationId: string | null;
}

function matchesLocationWhere(loc: TestLocation, where: Prisma.LocationWhereInput): boolean {
  if (where.id && typeof where.id === "object" && "in" in where.id && Array.isArray(where.id.in)) {
    if (!where.id.in.includes(loc.id)) {
      return false;
    }
  }
  if (where.organizationId && loc.organizationId !== where.organizationId) {
    return false;
  }
  if (
    where.status &&
    typeof where.status === "object" &&
    "notIn" in where.status &&
    Array.isArray(where.status.notIn)
  ) {
    if (where.status.notIn.includes(loc.status)) {
      return false;
    }
  }
  if (Array.isArray(where.OR) && where.OR.length > 0) {
    const anyOr = where.OR.some((clause) => matchesLocationWhere(loc, clause));
    if (!anyOr) {
      return false;
    }
  }
  if (Array.isArray(where.AND) && where.AND.length > 0) {
    const allAnd = where.AND.every((clause) => matchesLocationWhere(loc, clause));
    if (!allAnd) {
      return false;
    }
  }
  if (where.NOT && !Array.isArray(where.NOT)) {
    if (matchesLocationWhere(loc, where.NOT)) {
      return false;
    }
  }
  if (
    where.path &&
    typeof where.path === "object" &&
    "startsWith" in where.path &&
    typeof where.path.startsWith === "string"
  ) {
    if (!loc.path.startsWith(where.path.startsWith)) {
      return false;
    }
  }
  return true;
}

function createMemoryStore(
  locations: TestLocation[],
  roles: TestRole[],
  userScopes: TestUserScope[],
  systemStatuses: TestSystemStatus[]
): AuthScopeStore {
  return {
    async findUserScopes(userId, organizationId) {
      return userScopes
        .filter((us) => us.userId === userId && us.organizationId === organizationId)
        .map((us) => {
          const role = roles.find(
            (r) => r.id === us.roleId && r.organizationId === organizationId
          )!;
          const location = us.locationId
            ? locations.find((l) => l.id === us.locationId) ?? null
            : null;
          return {
            role: {
              id: role.id,
              code: role.code,
              name: role.name,
              rolePermissions: role.permissions.map((code) => ({ permission: { code } })),
            },
            location: location
              ? {
                  id: location.id,
                  code: location.code,
                  name: location.name,
                  path: location.path,
                  status: location.status,
                  organizationId: location.organizationId,
                }
              : null,
          };
        });
    },
    async findHiddenStatusCodes(organizationId) {
      return systemStatuses
        .filter(
          (s) =>
            s.organizationId === organizationId &&
            s.entityType === ENTITY_TYPE.LOCATION &&
            s.hidesFromScope &&
            s.isActive
        )
        .map((s) => s.code);
    },
    async findHiddenLocationPaths(organizationId, hiddenStatusCodes) {
      if (hiddenStatusCodes.length === 0) {
        return [];
      }
      return locations
        .filter(
          (l) => l.organizationId === organizationId && hiddenStatusCodes.includes(l.status)
        )
        .map((l) => l.path);
    },
    async findLocationById(locationId) {
      return locations.find((l) => l.id === locationId) ?? null;
    },
    async findLocationsByFilter(where) {
      return locations
        .filter((l) => matchesLocationWhere(l, where))
        .map(({ id, code, name, path, status, parentId }) => ({
          id,
          code,
          name,
          path,
          status,
          parentId,
        }));
    },
  };
}

describe("Phân quyền theo phạm vi (getUserScope, scopedLocationFilter, can)", () => {
  const ORG_TB = "org_tb";
  const ORG_OTHER = "org_other";

  const systemStatuses: TestSystemStatus[] = [
    {
      organizationId: ORG_TB,
      entityType: ENTITY_TYPE.LOCATION,
      code: "ACTIVE",
      hidesFromScope: false,
      isActive: true,
    },
    {
      organizationId: ORG_TB,
      entityType: ENTITY_TYPE.LOCATION,
      code: "HIDDEN",
      hidesFromScope: true,
      isActive: true,
    },
    {
      organizationId: ORG_TB,
      entityType: ENTITY_TYPE.LOCATION,
      code: "CUSTOM_ARCHIVED",
      hidesFromScope: true,
      isActive: true,
    },
  ];

  const baseLocations: TestLocation[] = [
    {
      id: "toa_f",
      organizationId: ORG_TB,
      parentId: null,
      code: "TOA_F",
      name: "Tòa F",
      path: "/toa_f/",
      status: "ACTIVE",
    },
    {
      id: "tang_2",
      organizationId: ORG_TB,
      parentId: "toa_f",
      code: "T2",
      name: "Tầng 2",
      path: "/toa_f/tang_2/",
      status: "ACTIVE",
    },
    {
      id: "f209",
      organizationId: ORG_TB,
      parentId: "tang_2",
      code: "F2.09",
      name: "Phòng máy F2.09",
      path: "/toa_f/tang_2/f209/",
      status: "ACTIVE",
    },
    {
      id: "tang_3",
      organizationId: ORG_TB,
      parentId: "toa_f",
      code: "T3",
      name: "Tầng 3",
      path: "/toa_f/tang_3/",
      status: "ACTIVE",
    },
    {
      id: "f301",
      organizationId: ORG_TB,
      parentId: "tang_3",
      code: "F3.01",
      name: "Phòng học F3.01",
      path: "/toa_f/tang_3/f301/",
      status: "ACTIVE",
    },
    {
      id: "ktx_a",
      organizationId: ORG_TB,
      parentId: null,
      code: "KTX_A",
      name: "Ký túc xá A",
      path: "/ktx_a/",
      status: "ACTIVE",
    },
    {
      id: "ktx_a_101",
      organizationId: ORG_TB,
      parentId: "ktx_a",
      code: "A101",
      name: "Phòng A101",
      path: "/ktx_a/ktx_a_101/",
      status: "ACTIVE",
    },
    {
      id: "abc",
      organizationId: ORG_TB,
      parentId: null,
      code: "ABC",
      name: "Khu ABC",
      path: "/abc/",
      status: "ACTIVE",
    },
    {
      id: "abc_room",
      organizationId: ORG_TB,
      parentId: "abc",
      code: "ABC_1",
      name: "Phòng ABC 1",
      path: "/abc/abc_room/",
      status: "ACTIVE",
    },
    {
      id: "abcd",
      organizationId: ORG_TB,
      parentId: null,
      code: "ABCD",
      name: "Khu ABCD",
      path: "/abcd/",
      status: "ACTIVE",
    },
    {
      id: "nhanh_an",
      organizationId: ORG_TB,
      parentId: "toa_f",
      code: "NHANH_AN",
      name: "Nhánh tạm ẩn",
      path: "/toa_f/nhanh_an/",
      status: "CUSTOM_ARCHIVED",
    },
    {
      id: "phong_trong_nhanh_an",
      organizationId: ORG_TB,
      parentId: "nhanh_an",
      code: "P_AN_1",
      name: "Phòng thuộc nhánh ẩn",
      path: "/toa_f/nhanh_an/phong_trong_nhanh_an/",
      status: "ACTIVE",
    },
    {
      id: "other_loc",
      organizationId: ORG_OTHER,
      parentId: null,
      code: "OTHER_1",
      name: "Tòa nhà tổ chức khác",
      path: "/other_loc/",
      status: "ACTIVE",
    },
  ];

  const roles: TestRole[] = [
    {
      id: "role_manager",
      organizationId: ORG_TB,
      code: "QUAN_LY",
      name: "Quản lý",
      permissions: ["location.read", "location.write", "location.manage", "asset.write"],
    },
    {
      id: "role_tech",
      organizationId: ORG_TB,
      code: "KY_THUAT",
      name: "Kỹ thuật",
      permissions: ["location.read", "asset.write"],
    },
    {
      id: "role_viewer",
      organizationId: ORG_TB,
      code: "XEM",
      name: "Người xem",
      permissions: ["location.read"],
    },
  ];

  const userA: AuthUserContext = { id: "user_a", organizationId: ORG_TB, isActive: true };
  const userB: AuthUserContext = { id: "user_b", organizationId: ORG_TB, isActive: true };
  const userC: AuthUserContext = { id: "user_c", organizationId: ORG_TB, isActive: true };
  const userNoScope: AuthUserContext = { id: "user_none", organizationId: ORG_TB, isActive: true };
  const userInactive: AuthUserContext = {
    id: "user_a",
    organizationId: ORG_TB,
    isActive: false,
  };
  const userOtherOrg: AuthUserContext = {
    id: "user_other",
    organizationId: ORG_OTHER,
    isActive: true,
  };

  const userScopes: TestUserScope[] = [
    { userId: "user_a", organizationId: ORG_TB, roleId: "role_manager", locationId: "toa_f" },
    { userId: "user_b", organizationId: ORG_TB, roleId: "role_manager", locationId: "ktx_a" },
    { userId: "user_c", organizationId: ORG_TB, roleId: "role_tech", locationId: "tang_2" },
    { userId: "user_c", organizationId: ORG_TB, roleId: "role_viewer", locationId: null },
  ];

  const store = createMemoryStore(baseLocations, roles, userScopes, systemStatuses);

  it("1. A thấy mọi phòng con Tòa F, KHÔNG thấy KTX-A; B ngược lại", async () => {
    const locsA = await getAccessibleLocationsForSelector(userA, store);
    const idsA = locsA.map((l) => l.id);
    expect(idsA).toEqual(expect.arrayContaining(["toa_f", "tang_2", "f209", "tang_3", "f301"]));
    expect(idsA).not.toContain("ktx_a");
    expect(idsA).not.toContain("ktx_a_101");

    expect(await can(userA, "location.read", "f209", store)).toBe(true);
    expect(await can(userA, "location.read", "f301", store)).toBe(true);
    expect(await can(userA, "location.read", "ktx_a", store)).toBe(false);
    expect(await can(userA, "location.read", "ktx_a_101", store)).toBe(false);

    const locsB = await getAccessibleLocationsForSelector(userB, store);
    const idsB = locsB.map((l) => l.id);
    expect(idsB).toEqual(["ktx_a", "ktx_a_101"]);
    expect(await can(userB, "location.read", "ktx_a_101", store)).toBe(true);
    expect(await can(userB, "location.read", "toa_f", store)).toBe(false);
    expect(await can(userB, "location.read", "f209", store)).toBe(false);
  });

  it("2. Node có id là tiền tố của id khác ('abc' và 'abcd') không bị lẫn phạm vi", async () => {
    const prefixStore = createMemoryStore(
      baseLocations,
      roles,
      [{ userId: "user_abc", organizationId: ORG_TB, roleId: "role_manager", locationId: "abc" }],
      systemStatuses
    );
    const userAbc: AuthUserContext = { id: "user_abc", organizationId: ORG_TB, isActive: true };

    const accessible = await getAccessibleLocationsForSelector(userAbc, prefixStore);
    expect(accessible.map((l) => l.id)).toEqual(["abc", "abc_room"]);
    expect(await can(userAbc, "location.read", "abc_room", prefixStore)).toBe(true);
    expect(await can(userAbc, "location.read", "abcd", prefixStore)).toBe(false);
  });

  it("3. C: quyền ghi chỉ có ở Tầng 2, không có ở Tầng 3; quyền xem có ở mọi nơi (không gộp chéo)", async () => {
    expect(await can(userC, "asset.write", "tang_2", store)).toBe(true);
    expect(await can(userC, "asset.write", "f209", store)).toBe(true);
    expect(await can(userC, "asset.write", "tang_3", store)).toBe(false);
    expect(await can(userC, "asset.write", "f301", store)).toBe(false);
    expect(await can(userC, "asset.write", "ktx_a", store)).toBe(false);

    expect(await can(userC, "location.read", "f209", store)).toBe(true);
    expect(await can(userC, "location.read", "f301", store)).toBe(true);
    expect(await can(userC, "location.read", "ktx_a_101", store)).toBe(true);
  });

  it("4. Người dùng không có cặp nào: can() luôn false, scopedLocationFilter trả về điều kiện rỗng", async () => {
    expect(await can(userNoScope, "location.read", "toa_f", store)).toBe(false);
    expect(await can(userNoScope, "location.read", null, store)).toBe(false);

    const filter = await scopedLocationFilter(userNoScope, store);
    expect(filter).toEqual({ id: { in: [] } });

    const accessible = await getAccessibleLocationsForSelector(userNoScope, store);
    expect(accessible).toEqual([]);
  });

  it("5. Người dùng tổ chức khác: không thấy gì của tổ chức này", async () => {
    expect(await can(userOtherOrg, "location.read", "toa_f", store)).toBe(false);
    const locs = await getAccessibleLocationsForSelector(userOtherOrg, store);
    expect(locs).toEqual([]);
  });

  it("6. Người dùng isActive = false bị từ chối hoàn toàn", async () => {
    const scope = await getUserScope(userInactive, store);
    expect(scope.pairs).toEqual([]);
    expect(await can(userInactive, "location.read", "toa_f", store)).toBe(false);
    expect(await scopedLocationFilter(userInactive, store)).toEqual({ id: { in: [] } });
  });

  it("7. Danh sách node trong bộ chọn phạm vi chỉ chứa node nằm trong phạm vi", async () => {
    const locsA = await getAccessibleLocationsForSelector(userA, store);
    expect(locsA.every((l) => l.path.startsWith("/toa_f/"))).toBe(true);
    expect(locsA.some((l) => l.id === "other_loc" || l.id === "ktx_a" || l.id === "abcd")).toBe(
      false
    );
  });

  it("8a. Node có trạng thái hides_from_scope = true bị ẩn khỏi bộ chọn và quyền thường", async () => {
    // C (có XEM toàn tổ chức, không có location.manage) không thấy nhánh CUSTOM_ARCHIVED
    expect(await can(userC, "location.read", "nhanh_an", store)).toBe(false);
    expect(await can(userC, "location.read", "phong_trong_nhanh_an", store)).toBe(false);
    const locsC = await getAccessibleLocationsForSelector(userC, store);
    expect(locsC.map((l) => l.id)).not.toContain("nhanh_an");
    expect(locsC.map((l) => l.id)).not.toContain("phong_trong_nhanh_an");

    // Người dùng được gán trực tiếp ở node bị ẩn cũng không có hiệu lực
    const hiddenScopeStore = createMemoryStore(
      baseLocations,
      roles,
      [
        {
          userId: "user_hidden",
          organizationId: ORG_TB,
          roleId: "role_manager",
          locationId: "phong_trong_nhanh_an",
        },
      ],
      systemStatuses
    );
    const userHidden: AuthUserContext = { id: "user_hidden", organizationId: ORG_TB, isActive: true };
    expect((await getUserScope(userHidden, hiddenScopeStore)).pairs).toEqual([]);
    expect(
      await can(userHidden, "location.manage", "phong_trong_nhanh_an", hiddenScopeStore)
    ).toBe(false);
  });

  it("8b. Người có quyền location.manage trong phạm vi chứa node ẩn vẫn thấy và bật lại được", async () => {
    // A có location.manage ở Tòa F (đang ACTIVE) => vẫn thao tác được location.manage trên nhanh_an
    expect(await can(userA, "location.manage", "nhanh_an", store)).toBe(true);
    expect(await can(userA, "location.manage", "phong_trong_nhanh_an", store)).toBe(true);
    // Nhưng các quyền nghiệp vụ khác trên node ẩn vẫn bị từ chối
    expect(await can(userA, "asset.write", "nhanh_an", store)).toBe(false);

    // Bộ chọn phạm vi mặc định không hiện node ẩn, nhưng chế độ quản lý cây (includeHiddenForManage) thì hiện
    const selectorA = await getAccessibleLocationsForSelector(userA, store);
    expect(selectorA.map((l) => l.id)).not.toContain("nhanh_an");

    const manageFilter = await scopedLocationFilter(userA, store, {
      includeHiddenForManage: true,
    });
    const manageVisible = await store.findLocationsByFilter(manageFilter);
    expect(manageVisible.map((l) => l.id)).toContain("nhanh_an");
    expect(manageVisible.map((l) => l.id)).toContain("phong_trong_nhanh_an");

    // B (chỉ có quyền ở KTX-A) không thấy node ẩn thuộc Tòa F kể cả với includeHiddenForManage
    expect(await can(userB, "location.manage", "nhanh_an", store)).toBe(false);
  });

  it("9. Đổi cha (reparent) cập nhật path mới làm thay đổi phạm vi truy cập ngay lập tức", async () => {
    // Mô phỏng f209 được chuyển cha từ Tòa F (/toa_f/tang_2/f209/) sang KTX-A (/ktx_a/f209/)
    const reparentedLocations = baseLocations.map((loc) =>
      loc.id === "f209" ? { ...loc, parentId: "ktx_a", path: "/ktx_a/f209/" } : loc
    );
    const reparentedStore = createMemoryStore(
      reparentedLocations,
      roles,
      userScopes,
      systemStatuses
    );

    // A (Tòa F) mất quyền với f209; B (KTX-A) có quyền với f209
    expect(await can(userA, "location.read", "f209", reparentedStore)).toBe(false);
    expect(await can(userB, "location.read", "f209", reparentedStore)).toBe(true);

    const locsA = await getAccessibleLocationsForSelector(userA, reparentedStore);
    const locsB = await getAccessibleLocationsForSelector(userB, reparentedStore);
    expect(locsA.map((l) => l.id)).not.toContain("f209");
    expect(locsB.map((l) => l.id)).toContain("f209");
  });

  it("10. Trạng thái ASSET 'INACTIVE' có hides_from_scope = true KHÔNG làm ẩn phòng nào", async () => {
    const statusesWithAssetInactive: TestSystemStatus[] = [
      ...systemStatuses,
      {
        organizationId: ORG_TB,
        entityType: ENTITY_TYPE.ASSET,
        code: "INACTIVE",
        hidesFromScope: true,
        isActive: true,
      },
    ];
    const locationsWithInactiveCode: TestLocation[] = baseLocations.map((loc) =>
      loc.id === "f301" ? { ...loc, status: "INACTIVE" } : loc
    );
    const assetStatusStore = createMemoryStore(
      locationsWithInactiveCode,
      roles,
      userScopes,
      statusesWithAssetInactive
    );

    const scopeA = await getUserScope(userA, assetStatusStore);
    expect(scopeA.hiddenStatusCodes).not.toContain("INACTIVE");
    expect(await can(userA, "location.read", "f301", assetStatusStore)).toBe(true);
    const locsA = await getAccessibleLocationsForSelector(userA, assetStatusStore);
    expect(locsA.map((l) => l.id)).toContain("f301");
  });

  it("11. scopedAssetFilter và scopedStockFilter cô lập tài sản giữa Tòa F và KTX-A", async () => {
    const sampleAssets = [
      { id: "asset_f209", organizationId: ORG_TB, locationId: "f209" },
      { id: "asset_ktx", organizationId: ORG_TB, locationId: "ktx_a_101" },
    ];

    const matchAsset = (
      asset: { id: string; organizationId: string; locationId: string },
      filter: Prisma.AssetWhereInput
    ) => {
      if (filter.id && typeof filter.id === "object" && "in" in filter.id) {
        return Array.isArray(filter.id.in) && filter.id.in.includes(asset.id);
      }
      if (filter.organizationId !== asset.organizationId) {
        return false;
      }
      const loc = baseLocations.find((l) => l.id === asset.locationId);
      return Boolean(loc && filter.location && matchesLocationWhere(loc, filter.location));
    };

    const assetFilterA = await scopedAssetFilter(userA, store);
    const assetFilterB = await scopedAssetFilter(userB, store);
    const stockFilterA = await scopedStockFilter(userA, store);
    const assetFilterNone = await scopedAssetFilter(userNoScope, store);

    expect(sampleAssets.filter((a) => matchAsset(a, assetFilterA)).map((a) => a.id)).toEqual([
      "asset_f209",
    ]);
    expect(sampleAssets.filter((a) => matchAsset(a, assetFilterB)).map((a) => a.id)).toEqual([
      "asset_ktx",
    ]);
    expect(stockFilterA).toEqual(assetFilterA);
    expect(assetFilterNone).toEqual({ id: { in: [] } });
  });
});
