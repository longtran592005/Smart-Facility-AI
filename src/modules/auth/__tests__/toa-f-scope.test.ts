import type { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  can,
  getAccessibleLocationsForSelector,
  type AuthScopeStore,
  type AuthUserContext,
} from "../service";

interface NodeItem {
  id: string;
  organizationId: string;
  parentId: string | null;
  code: string;
  name: string;
  path: string;
  status: string;
}

function buildToaFTree(): NodeItem[] {
  const org = "org_tdhtb";
  const nodes: NodeItem[] = [
    {
      id: "cs_chinh",
      organizationId: org,
      parentId: null,
      code: "CS_CHINH",
      name: "Cơ sở chính",
      path: "/cs_chinh/",
      status: "ACTIVE",
    },
    {
      id: "toa_f",
      organizationId: org,
      parentId: "cs_chinh",
      code: "TOA_F",
      name: "Tòa F",
      path: "/cs_chinh/toa_f/",
      status: "ACTIVE",
    },
  ];

  for (let f = 1; f <= 5; f++) {
    nodes.push({
      id: `t${f}`,
      organizationId: org,
      parentId: "toa_f",
      code: `T${f}`,
      name: `Tầng ${f}`,
      path: `/cs_chinh/toa_f/t${f}/`,
      status: "ACTIVE",
    });
  }

  for (const code of ["F1.18", "TV", "VP_CNKT", "MOT_CUA", "PM_T1"]) {
    nodes.push({
      id: `r_${code}`,
      organizationId: org,
      parentId: "t1",
      code,
      name: code,
      path: `/cs_chinh/toa_f/t1/r_${code}/`,
      status: "ACTIVE",
    });
  }

  for (const code of ["F2.05", "F2.09", "VP_KT", "VP_TC", "HOI_THAO"]) {
    nodes.push({
      id: `r_${code}`,
      organizationId: org,
      parentId: "t2",
      code,
      name: code,
      path: `/cs_chinh/toa_f/t2/r_${code}/`,
      status: "ACTIVE",
    });
  }

  for (const f of [3, 4, 5]) {
    for (let i = 1; i <= 16; i++) {
      const code = `F${f}.${String(i).padStart(2, "0")}`;
      nodes.push({
        id: `r_${code}`,
        organizationId: org,
        parentId: `t${f}`,
        code,
        name: `Phòng ${code}`,
        path: `/cs_chinh/toa_f/t${f}/r_${code}/`,
        status: "ACTIVE",
      });
    }
  }

  return nodes;
}

describe("Phân quyền trên cây Tòa F (58 phòng)", () => {
  const tree = buildToaFTree();

  const store: AuthScopeStore = {
    async findUserScopes(userId) {
      if (userId === "mgr_toa_f") {
        return [
          {
            role: {
              id: "r_mgr",
              code: "FACILITY_MANAGER",
              name: "Quản lý CSVC",
              rolePermissions: [
                { permission: { code: "location.read" } },
                { permission: { code: "location.manage" } },
              ],
            },
            location: tree.find((n) => n.id === "toa_f")!,
          },
        ];
      }
      if (userId === "tech_t2") {
        return [
          {
            role: {
              id: "r_tech",
              code: "TECHNICIAN",
              name: "Kỹ thuật viên",
              rolePermissions: [
                { permission: { code: "location.read" } },
                { permission: { code: "asset.manage" } },
              ],
            },
            location: tree.find((n) => n.id === "t2")!,
          },
        ];
      }
      return [];
    },
    async findHiddenStatusCodes() {
      return ["HIDDEN"];
    },
    async findHiddenLocationPaths() {
      return [];
    },
    async findLocationById(locationId) {
      return tree.find((n) => n.id === locationId) ?? null;
    },
    async findLocationsByFilter(where: Prisma.LocationWhereInput) {
      if (where.OR && Array.isArray(where.OR)) {
        const prefixes = where.OR.map((c) =>
          c.path && typeof c.path === "object" && "startsWith" in c.path
            ? (c.path.startsWith as string)
            : ""
        ).filter(Boolean);
        return tree.filter((n) => prefixes.some((p) => n.path.startsWith(p)));
      }
      return [];
    },
  };

  it("người có phạm vi Tòa F thấy toàn bộ 64 node thuộc Tòa F (1 tòa + 5 tầng + 58 phòng, không gồm node cha Cơ sở chính)", async () => {
    const mgr: AuthUserContext = { id: "mgr_toa_f", organizationId: "org_tdhtb", isActive: true };
    const visible = await getAccessibleLocationsForSelector(mgr, store);
    expect(visible).toHaveLength(64);
    expect(await can(mgr, "location.read", "r_F1.18", store)).toBe(true);
    expect(await can(mgr, "location.read", "r_F2.05", store)).toBe(true);
    expect(await can(mgr, "location.read", "r_F5.16", store)).toBe(true);
  });

  it("người có phạm vi Tầng 2 chỉ thấy Tầng 2 và 5 phòng thuộc Tầng 2 (6 node)", async () => {
    const tech: AuthUserContext = { id: "tech_t2", organizationId: "org_tdhtb", isActive: true };
    const visible = await getAccessibleLocationsForSelector(tech, store);
    expect(visible).toHaveLength(6);
    expect(visible.map((n) => n.code)).toEqual([
      "T2",
      "F2.05",
      "F2.09",
      "VP_KT",
      "VP_TC",
      "HOI_THAO",
    ]);

    expect(await can(tech, "asset.manage", "r_F2.05", store)).toBe(true);
    expect(await can(tech, "asset.manage", "r_F2.09", store)).toBe(true);
    expect(await can(tech, "asset.manage", "r_F1.18", store)).toBe(false);
    expect(await can(tech, "asset.manage", "r_F3.01", store)).toBe(false);
  });
});
