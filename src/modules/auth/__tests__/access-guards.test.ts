import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SYSTEM_PERMISSIONS } from "@/lib/permissions";
import { assertNoPrivilegeEscalation, assertNotLastAdmin } from "../access-service";
import { validateScopeSelection } from "../scope-cookie";
import type { AuthScopeStore, AuthUserContext } from "../service";

function createAccessTestStore(): AuthScopeStore {
  const locations = [
    {
      id: "toa_f",
      organizationId: "org_tb",
      parentId: null,
      code: "TOA_F",
      name: "Tòa F",
      path: "/toa_f/",
      status: "ACTIVE",
    },
    {
      id: "tang_2",
      organizationId: "org_tb",
      parentId: "toa_f",
      code: "T2",
      name: "Tầng 2",
      path: "/toa_f/tang_2/",
      status: "ACTIVE",
    },
    {
      id: "ktx_a",
      organizationId: "org_tb",
      parentId: null,
      code: "KTX_A",
      name: "KTX A",
      path: "/ktx_a/",
      status: "ACTIVE",
    },
    {
      id: "tang_hidden",
      organizationId: "org_tb",
      parentId: "toa_f",
      code: "T_AN",
      name: "Tầng ẩn",
      path: "/toa_f/tang_hidden/",
      status: "HIDDEN",
    },
  ];

  return {
    async findUserScopes(userId, organizationId) {
      if (userId !== "mgr_f" || organizationId !== "org_tb") {
        return [];
      }
      // Người quản lý ở Tòa F có scope.manage, location.read, location.manage, asset.read (KHÔNG có role.manage)
      return [
        {
          role: {
            id: "role_fm",
            code: "FACILITY_MANAGER",
            name: "Quản lý CSVC",
            rolePermissions: [
              { permission: { code: "location.read" } },
              { permission: { code: "location.manage" } },
              { permission: { code: "asset.read" } },
              { permission: { code: "scope.manage" } },
            ],
          },
          location: locations[0],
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
}

describe("Kiểm tra bảo mật phân quyền (Chống leo thang, Quản trị viên cuối cùng, Cookie phạm vi)", () => {
  const mgrF: AuthUserContext = { id: "mgr_f", organizationId: "org_tb", isActive: true };
  const store = createAccessTestStore();
  const sameOrgUserLookup = async (id: string) =>
    id === "other_org_user"
      ? { id, organizationId: "org_other" }
      : id === "missing_user"
        ? null
        : { id, organizationId: "org_tb" };

  it("chống leo thang: người có scope.manage ở Tòa F không gán được vai trò ADMIN", async () => {
    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "target_user",
          targetLocationId: "tang_2",
          targetRolePermissions: SYSTEM_PERMISSIONS.map((p) => p.code),
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/vượt quá quyền/);
  });

  it("chống leo thang: người có scope.manage ở Tòa F không gán được ngoài Tòa F (KTX-A)", async () => {
    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "target_user",
          targetLocationId: "ktx_a",
          targetRolePermissions: ["location.read"],
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/không có quyền phân công/);
  });

  it("chống leo thang: không cho phép tự gán/nâng quyền cho chính mình", async () => {
    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "mgr_f",
          targetLocationId: "tang_2",
          targetRolePermissions: ["location.read"],
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/chính mình/);
  });

  it("từ chối khi targetUser không tồn tại hoặc khác tổ chức, và từ chối node ẩn nếu thiếu location.manage", async () => {
    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "other_org_user",
          targetLocationId: "tang_2",
          targetRolePermissions: ["location.read"],
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/cùng tổ chức/);

    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "missing_user",
          targetLocationId: "tang_2",
          targetRolePermissions: ["location.read"],
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/cùng tổ chức/);

    // Tạo actor chỉ có scope.manage (KHÔNG có location.manage) ở Tòa F -> bị từ chối khi gán vào node ẩn
    const noLocManageStore: AuthScopeStore = {
      ...store,
      async findUserScopes(userId) {
        if (userId !== "scope_only") return [];
        return [
          {
            role: {
              id: "r_scope_only",
              code: "SCOPE_ONLY",
              name: "Chỉ phân phạm vi",
              rolePermissions: [
                { permission: { code: "scope.manage" } },
                { permission: { code: "location.read" } },
              ],
            },
            location: {
              id: "toa_f",
              code: "TOA_F",
              name: "Tòa F",
              path: "/toa_f/",
              status: "ACTIVE",
              organizationId: "org_tb",
            },
          },
        ];
      },
    };
    const scopeOnlyActor: AuthUserContext = {
      id: "scope_only",
      organizationId: "org_tb",
      isActive: true,
    };

    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: scopeOnlyActor,
          targetUserId: "target_user",
          targetLocationId: "tang_hidden",
          targetRolePermissions: ["location.read"],
        },
        { authStore: noLocManageStore, findTargetUser: sameOrgUserLookup }
      )
    ).rejects.toThrow(/đang bị ẩn/);
  });

  it("chấp nhận gán vai trò có quyền nằm trong tập quyền của người gán tại Tòa F", async () => {
    await expect(
      assertNoPrivilegeEscalation(
        {
          actor: mgrF,
          targetUserId: "target_user",
          targetLocationId: "tang_2",
          targetRolePermissions: ["location.read", "asset.read"],
        },
        { authStore: store, findTargetUser: sameOrgUserLookup }
      )
    ).resolves.toBeUndefined();
  });

  it("quản trị viên cuối cùng: chặn khi chỉ còn 0 admin khác, cho phép khi còn >= 1 admin khác", async () => {
    await expect(
      assertNotLastAdmin("org_tb", "admin_1", {
        async countOtherActiveOrgWideAdmins() {
          return 0;
        },
      })
    ).rejects.toThrow(/cuối cùng/);

    await expect(
      assertNotLastAdmin("org_tb", "admin_1", {
        async countOtherActiveOrgWideAdmins() {
          return 1;
        },
      })
    ).resolves.toBeUndefined();
  });

  it("cookie phạm vi bị sửa sang node ngoài phạm vi thì bị bỏ qua và quay về 'all'", () => {
    const accessible = [
      {
        id: "toa_f",
        code: "TOA_F",
        name: "Tòa F",
        path: "/toa_f/",
        status: "ACTIVE",
        parentId: null,
      },
    ];

    const tampered = validateScopeSelection("ktx_a", accessible);
    expect(tampered.selectedLocationId).toBe("all");
    expect(tampered.selectedLocation).toBeNull();

    const valid = validateScopeSelection("toa_f", accessible);
    expect(valid.selectedLocationId).toBe("toa_f");
    expect(valid.selectedLocation?.code).toBe("TOA_F");
  });

  it("cấu trúc bảo vệ admin cuối: mọi hàm thay đổi admin ORG-WIDE đều gọi acquireAdminGuardLock trước assertNotLastAdmin", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/modules/auth/access-service.ts"),
      "utf8"
    );

    const guardedFunctions = [
      "setUserActive",
      "removeUserScope",
      "changeUserScopeRole",
      "updateRolePermissions",
    ];

    for (const fnName of guardedFunctions) {
      const start = source.indexOf(`export async function ${fnName}(`);
      expect(start).toBeGreaterThan(-1);
      const nextExport = source.indexOf("export async function ", start + 1);
      const body = nextExport === -1 ? source.slice(start) : source.slice(start, nextExport);

      const lockIdx = body.indexOf("await acquireAdminGuardLock(");
      expect(lockIdx).toBeGreaterThan(-1);

      if (fnName !== "updateRolePermissions") {
        const checkIdx = body.indexOf("await assertNotLastAdmin(");
        expect(checkIdx).toBeGreaterThan(lockIdx);
      } else {
        const sysCheckIdx = body.indexOf("if (role.isSystem");
        expect(sysCheckIdx).toBeGreaterThan(lockIdx);
      }
    }
  });
});
