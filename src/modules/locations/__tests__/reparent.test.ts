import { describe, expect, it } from "vitest";
import { ENTITY_TYPE } from "@/lib/constants";
import type { AuthScopeStore, AuthUserContext } from "@/modules/auth/service";
import { reparentLocation, type ReparentStore } from "../service";

interface MemLoc {
  id: string;
  organizationId: string;
  parentId: string | null;
  code: string;
  name: string;
  path: string;
  status: string;
  levelOrder: number;
  canBeRoot: boolean;
}

function createReparentTestStores(initialLocations: MemLoc[], managerScopeLocId: string | null) {
  const locations = initialLocations.map((l) => ({ ...l }));
  const callOrder: string[] = [];

  const authStore: AuthScopeStore = {
    async findUserScopes(userId) {
      if (userId !== "user_f") return [];
      const scopeLoc = managerScopeLocId
        ? locations.find((l) => l.id === managerScopeLocId) ?? null
        : null;
      return [
        {
          role: {
            id: "role_mgr",
            code: "FACILITY_MANAGER",
            name: "Quản lý CSVC",
            rolePermissions: [
              { permission: { code: "location.read" } },
              { permission: { code: "location.manage" } },
            ],
          },
          location: scopeLoc
            ? {
                id: scopeLoc.id,
                code: scopeLoc.code,
                name: scopeLoc.name,
                path: scopeLoc.path,
                status: scopeLoc.status,
                organizationId: scopeLoc.organizationId,
              }
            : null,
        },
      ];
    },
    async findHiddenStatusCodes() {
      return ["HIDDEN"];
    },
    async findHiddenLocationPaths() {
      return [];
    },
    async findLocationById(locationId) {
      return locations.find((l) => l.id === locationId) ?? null;
    },
    async findLocationsByFilter() {
      return [];
    },
  };

  const reparentStore: ReparentStore = {
    async runInTransaction(fn) {
      return fn({
        async acquireOrgLock() {
          callOrder.push("acquireOrgLock");
        },
        async checkCanManage() {
          callOrder.push("checkCanManage");
          return true;
        },
        async findLocation(id) {
          const l = locations.find((x) => x.id === id);
          return l
            ? {
                id: l.id,
                organizationId: l.organizationId,
                parentId: l.parentId,
                path: l.path,
                code: l.code,
                levelOrder: l.levelOrder,
                canBeRoot: l.canBeRoot,
              }
            : null;
        },
        async findSiblingByCode(organizationId, parentId, code, excludeId) {
          const found = locations.find(
            (x) =>
              x.organizationId === organizationId &&
              x.parentId === parentId &&
              x.code === code &&
              x.id !== excludeId
          );
          return found ? { id: found.id } : null;
        },
        async findSubtree(organizationId, pathPrefix) {
          return locations
            .filter((x) => x.organizationId === organizationId && x.path.startsWith(pathPrefix))
            .map((x) => ({ id: x.id, path: x.path }));
        },
        async updateNodePathAndParent(id, parentId, path) {
          const target = locations.find((x) => x.id === id);
          if (target) {
            target.parentId = parentId;
            target.path = path;
          }
        },
        async updateNodePath(id, path) {
          const target = locations.find((x) => x.id === id);
          if (target) {
            target.path = path;
          }
        },
        async writeAudit() {
          // Bỏ qua ghi DB trong unit test
        },
      });
    },
  };

  return { locations, authStore, reparentStore, callOrder };
}

describe("Chuyển cha cây vị trí (reparentLocation)", () => {
  const ORG = "org_tb";
  const userToaF: AuthUserContext = { id: "user_f", organizationId: ORG, isActive: true };
  const userNoPerm: AuthUserContext = { id: "user_none", organizationId: ORG, isActive: true };

  const seedLocations: MemLoc[] = [
    {
      id: "toa_f",
      organizationId: ORG,
      parentId: null,
      code: "TOA_F",
      name: "Tòa F",
      path: "/toa_f/",
      status: "ACTIVE",
      levelOrder: 3,
      canBeRoot: true,
    },
    {
      id: "t1",
      organizationId: ORG,
      parentId: "toa_f",
      code: "T1",
      name: "Tầng 1",
      path: "/toa_f/t1/",
      status: "ACTIVE",
      levelOrder: 4,
      canBeRoot: false,
    },
    {
      id: "t2",
      organizationId: ORG,
      parentId: "toa_f",
      code: "T2",
      name: "Tầng 2",
      path: "/toa_f/t2/",
      status: "ACTIVE",
      levelOrder: 4,
      canBeRoot: false,
    },
    {
      id: "lab",
      organizationId: ORG,
      parentId: "t1",
      code: "LAB",
      name: "Phòng máy",
      path: "/toa_f/t1/lab/",
      status: "ACTIVE",
      levelOrder: 5,
      canBeRoot: false,
    },
    {
      id: "zone_a",
      organizationId: ORG,
      parentId: "lab",
      code: "Z_A",
      name: "Dãy A",
      path: "/toa_f/t1/lab/zone_a/",
      status: "ACTIVE",
      levelOrder: 6,
      canBeRoot: false,
    },
    {
      id: "dup_room",
      organizationId: ORG,
      parentId: "t2",
      code: "LAB",
      name: "Phòng máy trùng mã",
      path: "/toa_f/t2/dup_room/",
      status: "ACTIVE",
      levelOrder: 5,
      canBeRoot: false,
    },
    {
      id: "ktx_a",
      organizationId: ORG,
      parentId: null,
      code: "KTX_A",
      name: "KTX A",
      path: "/ktx_a/",
      status: "ACTIVE",
      levelOrder: 3,
      canBeRoot: true,
    },
  ];

  it("cập nhật đúng path của node và toàn bộ cây con khi chuyển cha hợp lệ", async () => {
    const cleanSeed = seedLocations.filter((l) => l.id !== "dup_room");
    const { locations, authStore, reparentStore } = createReparentTestStores(cleanSeed, "toa_f");

    const res = await reparentLocation(
      userToaF,
      { locationId: "lab", newParentId: "t2" },
      { authStore, reparentStore }
    );

    expect(res.oldPath).toBe("/toa_f/t1/lab/");
    expect(res.newPath).toBe("/toa_f/t2/lab/");
    expect(res.updatedCount).toBe(2);
    expect(locations.find((l) => l.id === "lab")?.path).toBe("/toa_f/t2/lab/");
    expect(locations.find((l) => l.id === "lab")?.parentId).toBe("t2");
    expect(locations.find((l) => l.id === "zone_a")?.path).toBe("/toa_f/t2/lab/zone_a/");
  });

  it("chặn chuyển node vào chính nó hoặc vào node con của chính nó", async () => {
    const { authStore, reparentStore } = createReparentTestStores(seedLocations, "toa_f");

    await expect(
      reparentLocation(userToaF, { locationId: "t1", newParentId: "t1" }, { authStore, reparentStore })
    ).rejects.toThrow(/chính nó/);

    await expect(
      reparentLocation(
        userToaF,
        { locationId: "t1", newParentId: "zone_a" },
        { authStore, reparentStore }
      )
    ).rejects.toThrow(/nhánh con/);
  });

  it("chặn chuyển cha nếu trùng mã (code) với anh em ở cha mới", async () => {
    const { authStore, reparentStore } = createReparentTestStores(seedLocations, "toa_f");

    await expect(
      reparentLocation(userToaF, { locationId: "lab", newParentId: "t2" }, { authStore, reparentStore })
    ).rejects.toThrow(/đã tồn tại/);
  });

  it("người chỉ có phạm vi Tòa F không chuyển được node sang hoặc từ KTX-A", async () => {
    const { authStore, reparentStore } = createReparentTestStores(seedLocations, "toa_f");

    await expect(
      reparentLocation(
        userToaF,
        { locationId: "lab", newParentId: "ktx_a" },
        { authStore, reparentStore }
      )
    ).rejects.toThrow(/không có quyền/);

    await expect(
      reparentLocation(
        userToaF,
        { locationId: "ktx_a", newParentId: "toa_f" },
        { authStore, reparentStore }
      )
    ).rejects.toThrow(/không có quyền/);
  });

  it("người không có quyền bị service từ chối", async () => {
    const { authStore, reparentStore } = createReparentTestStores(seedLocations, "toa_f");
    expect(ENTITY_TYPE.LOCATION).toBe("LOCATION");

    await expect(
      reparentLocation(
        userNoPerm,
        { locationId: "lab", newParentId: "t2" },
        { authStore, reparentStore }
      )
    ).rejects.toThrow(/không có quyền/);
  });

  it("chuyển lên gốc (newParentId = null): kiểm tra quyền toàn tổ chức và location_types.can_be_root", async () => {
    const userOrgWide: AuthUserContext = { id: "user_f", organizationId: ORG, isActive: true };
    const { authStore: orgWideAuth, reparentStore: repStore } = createReparentTestStores(
      seedLocations,
      null
    );
    const { authStore: toaFAuth } = createReparentTestStores(seedLocations, "toa_f");

    // Chỉ có phạm vi Tòa F (không có quyền toàn tổ chức) -> bị từ chối khi chuyển lên gốc
    await expect(
      reparentLocation(
        userToaF,
        { locationId: "t1", newParentId: null },
        { authStore: toaFAuth, reparentStore: repStore }
      )
    ).rejects.toThrow(/không có quyền/);

    // Có quyền toàn tổ chức nhưng loại vị trí là Tầng (canBeRoot = false) -> bị từ chối
    await expect(
      reparentLocation(
        userOrgWide,
        { locationId: "t1", newParentId: null },
        { authStore: orgWideAuth, reparentStore: repStore }
      )
    ).rejects.toThrow(/không được phép đặt ở cấp gốc/);
  });

  it("lấy khóa tư vấn (acquireOrgLock) TRƯỚC khi kiểm tra can() bên trong transaction", async () => {
    const cleanSeed = seedLocations.filter((l) => l.id !== "dup_room");
    const { reparentStore, callOrder } = createReparentTestStores(cleanSeed, "toa_f");

    await reparentLocation(userToaF, { locationId: "lab", newParentId: "t2" }, { reparentStore });
    expect(callOrder[0]).toBe("acquireOrgLock");
    expect(callOrder[1]).toBe("checkCanManage");
  });
});
