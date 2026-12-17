import { describe, expect, it } from "vitest";
import {
  submitFaultReport,
  type FaultAssetRecord,
  type FaultLocationRecord,
  type FaultReportRecord,
  type FaultReportStore,
  type FaultStockRecord,
  type FaultStoreTx,
} from "../service";
import { updateSeatLayoutSchema } from "../schema";
import type { AuthScopeStore, AuthUserContext } from "@/modules/auth/service";

interface InMemoryFaultDb {
  locations: FaultLocationRecord[];
  issueTypes: Array<{
    id: string;
    organizationId: string;
    code: string;
    name: string;
    isActive: boolean;
  }>;
  assets: FaultAssetRecord[];
  stocks: FaultStockRecord[];
  reports: FaultReportRecord[];
  reportItems: Array<{
    id: string;
    organizationId: string;
    reportId: string;
    assetId: string | null;
    categoryId: string;
    quantity: number;
  }>;
  movements: Array<{
    organizationId: string;
    assetId: string;
    movementType: string;
  }>;
  auditLogs: Array<{
    action: string;
    entityType: string;
    entityId: string;
  }>;
  scopes: Array<{
    userId: string;
    roleCode: string;
    permissions: string[];
    locationId: string | null;
    locationPath: string | null;
  }>;
}

function createInMemoryFaultStore(db: InMemoryFaultDb): FaultReportStore {
  return {
    async runInTransaction<T>(fn: (tx: FaultStoreTx) => Promise<T>): Promise<T> {
      const scopeStore: AuthScopeStore = {
        async findUserScopes(userId) {
          return db.scopes
            .filter((s) => s.userId === userId)
            .map((s) => ({
              role: {
                id: `role_${s.roleCode}`,
                code: s.roleCode,
                name: s.roleCode,
                rolePermissions: s.permissions.map((code) => ({
                  permission: { code },
                })),
              },
              location: s.locationId
                ? {
                    id: s.locationId,
                    code: s.locationId,
                    name: s.locationId,
                    path: s.locationPath ?? "/loc_root/",
                    status: "ACTIVE",
                    organizationId: "org_1",
                  }
                : null,
            }));
        },
        async findHiddenStatusCodes() {
          return ["HIDDEN"];
        },
        async findHiddenLocationPaths() {
          return [];
        },
        async findLocationById(locationId) {
          const loc = db.locations.find((l) => l.id === locationId);
          if (!loc) return null;
          return {
            id: loc.id,
            organizationId: loc.organizationId,
            path:
              loc.id === "loc_f209"
                ? "/loc_root/loc_f/loc_f209/"
                : "/loc_root/loc_ktxa/",
            status: loc.status,
          };
        },
        async findLocationsByFilter() {
          return [];
        },
      };

      const tx: FaultStoreTx = {
        scopeStore,
        async findLocationById(locationId) {
          return db.locations.find((l) => l.id === locationId) ?? null;
        },
        async findIssueTypeById(organizationId, issueTypeId) {
          return (
            db.issueTypes.find(
              (i) => i.organizationId === organizationId && i.id === issueTypeId
            ) ?? null
          );
        },
        async findAssetsInLocation(organizationId, locationId, assetIds) {
          return db.assets.filter(
            (a) =>
              a.organizationId === organizationId &&
              a.locationId === locationId &&
              assetIds.includes(a.id)
          );
        },
        async findStocksInLocation(organizationId, locationId, categoryIds) {
          return db.stocks.filter(
            (s) =>
              s.organizationId === organizationId &&
              s.locationId === locationId &&
              categoryIds.includes(s.categoryId)
          );
        },
        async getCorroborateConfig() {
          return { thresholdDevices: 3, windowHours: 24 };
        },
        async findDuplicateAnonymousReport(params) {
          const match = db.reports.find((r) => {
            if (
              r.organizationId !== params.organizationId ||
              r.locationId !== params.locationId ||
              r.deviceHash !== params.deviceHash ||
              r.issueTypeId !== params.issueTypeId ||
              r.createdAt < params.since ||
              r.status === "FIXED" ||
              r.status === "REJECTED"
            ) {
              return false;
            }
            const items = db.reportItems.filter((i) => i.reportId === r.id);
            const assetIds = items
              .map((i) => i.assetId)
              .filter((id): id is string => id !== null)
              .sort();
            const bulkCats = items
              .filter((i) => i.assetId === null)
              .map((i) => i.categoryId)
              .sort();
            return (
              JSON.stringify(assetIds) ===
                JSON.stringify([...params.assetIds].sort()) &&
              JSON.stringify(bulkCats) ===
                JSON.stringify([...params.bulkCategoryIds].sort())
            );
          });
          return match ?? null;
        },
        async updateReportDescription(reportId, description) {
          const rep = db.reports.find((r) => r.id === reportId);
          if (rep) rep.description = description;
        },
        async createFaultReport(params) {
          const rep: FaultReportRecord = {
            id: `rep_${db.reports.length + 1}`,
            organizationId: params.organizationId,
            locationId: params.locationId,
            reporterUserId: params.reporterUserId,
            deviceHash: params.deviceHash,
            issueTypeId: params.issueTypeId,
            description: params.description,
            trust: params.trust,
            status: params.status,
            source: params.source,
            resolutionNote: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            closedAt: null,
          };
          db.reports.push(rep);
          for (const item of params.items) {
            db.reportItems.push({
              id: `item_${db.reportItems.length + 1}`,
              organizationId: params.organizationId,
              reportId: rep.id,
              assetId: item.assetId,
              categoryId: item.categoryId,
              quantity: item.quantity,
            });
          }
          return rep;
        },
        async updateAssetsStatus({ organizationId, assetIds, fromStatus, toStatus }) {
          let count = 0;
          for (const a of db.assets) {
            if (
              a.organizationId === organizationId &&
              assetIds.includes(a.id) &&
              a.status === fromStatus
            ) {
              a.status = toStatus;
              count += 1;
            }
          }
          return count;
        },
        async incrementStockBrokenQuantity({ stockId, delta }) {
          const s = db.stocks.find((st) => st.id === stockId);
          if (s) s.brokenQuantity += delta;
        },
        async createAssetMovements(movements) {
          for (const m of movements) {
            db.movements.push({
              organizationId: m.organizationId,
              assetId: m.assetId,
              movementType: m.movementType,
            });
          }
        },
        async findRecentAnonymousReportsForAssets({
          organizationId,
          locationId,
          assetIds,
          since,
        }) {
          const rows: Array<{
            reportId: string;
            deviceHash: string;
            trust: string;
            assetId: string;
          }> = [];
          for (const item of db.reportItems) {
            if (!item.assetId || !assetIds.includes(item.assetId)) continue;
            const rep = db.reports.find((r) => r.id === item.reportId);
            if (
              rep &&
              rep.organizationId === organizationId &&
              rep.locationId === locationId &&
              rep.createdAt >= since &&
              rep.status !== "REJECTED" &&
              (rep.trust === "UNVERIFIED" || rep.trust === "CORROBORATED")
            ) {
              rows.push({
                reportId: rep.id,
                deviceHash: rep.deviceHash,
                trust: rep.trust,
                assetId: item.assetId,
              });
            }
          }
          return rows;
        },
        async findRecentAnonymousReportsForCategories({
          organizationId,
          locationId,
          categoryIds,
          since,
        }) {
          const rows: Array<{
            reportId: string;
            deviceHash: string;
            trust: string;
            categoryId: string;
            quantity: number;
          }> = [];
          for (const item of db.reportItems) {
            if (item.assetId !== null || !categoryIds.includes(item.categoryId)) {
              continue;
            }
            const rep = db.reports.find((r) => r.id === item.reportId);
            if (
              rep &&
              rep.organizationId === organizationId &&
              rep.locationId === locationId &&
              rep.createdAt >= since &&
              rep.status !== "REJECTED" &&
              (rep.trust === "UNVERIFIED" || rep.trust === "CORROBORATED")
            ) {
              rows.push({
                reportId: rep.id,
                deviceHash: rep.deviceHash,
                trust: rep.trust,
                categoryId: item.categoryId,
                quantity: item.quantity,
              });
            }
          }
          return rows;
        },
        async upgradeReportsToCorroborated(reportIds) {
          for (const r of db.reports) {
            if (reportIds.includes(r.id) && r.trust === "UNVERIFIED") {
              r.trust = "CORROBORATED";
            }
          }
        },
        async countActiveSerializedAssets(organizationId, locationId) {
          return db.assets.filter(
            (a) =>
              a.organizationId === organizationId &&
              a.locationId === locationId &&
              a.status === "ACTIVE"
          ).length;
        },
        async writeAuditLog(params) {
          db.auditLogs.push({
            action: params.action,
            entityType: params.entityType,
            entityId: params.entityId,
          });
        },
      };

      return fn(tx);
    },
  };
}

function seedBaseDb(): InMemoryFaultDb {
  const assets: FaultAssetRecord[] = Array.from({ length: 120 }, (_, i) => ({
    id: `asset_${i + 1}`,
    organizationId: "org_1",
    locationId: "loc_f209",
    categoryId: "cat_pc",
    assetCode: `F209-M${i + 1}`,
    name: `Máy ${i + 1}`,
    status: "ACTIVE",
  }));

  return {
    locations: [
      {
        id: "loc_f209",
        organizationId: "org_1",
        code: "F2.09",
        name: "Phòng máy F2.09",
        status: "ACTIVE",
        minAvailableThreshold: 100,
      },
      {
        id: "loc_ktxa",
        organizationId: "org_1",
        code: "KTX-A",
        name: "Ký túc xá A",
        status: "ACTIVE",
        minAvailableThreshold: null,
      },
    ],
    issueTypes: [
      {
        id: "it_power",
        organizationId: "org_1",
        code: "NO_POWER",
        name: "Không lên nguồn",
        isActive: true,
      },
      {
        id: "it_screen",
        organizationId: "org_1",
        code: "DISPLAY",
        name: "Lỗi màn hình",
        isActive: true,
      },
    ],
    assets,
    stocks: [
      {
        id: "stock_chair",
        organizationId: "org_1",
        locationId: "loc_f209",
        categoryId: "cat_chair",
        quantity: 20,
        brokenQuantity: 2,
      },
    ],
    reports: [],
    reportItems: [],
    movements: [],
    auditLogs: [],
    scopes: [
      {
        userId: "user_f",
        roleCode: "LECTURER",
        permissions: ["fault.report", "fault.read"],
        locationId: "loc_f",
        locationPath: "/loc_root/loc_f/",
      },
    ],
  };
}

describe("Stage 2B: Fault Reporting & Seat Layout", () => {
  it("1. Báo hỏng ẩn danh không tự đổi trạng thái tài sản", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    const res = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Máy không lên",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1" },
      store
    );

    expect(res.trust).toBe("UNVERIFIED");
    expect(res.corroborated).toBe(false);
    expect(db.assets[0].status).toBe("ACTIVE");
  });

  it("2. Đủ 3 thiết bị khác nhau trong 24h sẽ đồng thuận (CORROBORATED) và đổi trạng thái sang FAULTY", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1" },
      store
    );
    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_screen",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_2" },
      store
    );
    const res3 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_3" },
      store
    );

    expect(res3.trust).toBe("CORROBORATED");
    expect(res3.corroborated).toBe(true);
    expect(db.assets[0].status).toBe("FAULTY");
    expect(db.reports.every((r) => r.trust === "CORROBORATED")).toBe(true);
  });

  it("3. Cùng một thiết bị báo 3 lần không đủ đồng thuận và bị chống trùng trong 24h", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    const r1 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Lần 1",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_same" },
      store
    );
    const r2 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Lần 2",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_same" },
      store
    );
    const r3 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_screen",
        description: "Lần 3 khác lỗi",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachments: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_same" },
      store
    );

    expect(r2.deduplicated).toBe(true);
    expect(r2.reportId).toBe(r1.reportId);
    expect(r3.corroborated).toBe(false);
    expect(db.assets[0].status).toBe("ACTIVE");
    expect(db.reports.length).toBe(2);
  });

  it("4. Người dùng ngoài phạm vi (Tòa F) không thể gửi báo cáo VERIFIED cho phòng ở KTX-A", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    const userF: AuthUserContext = {
      id: "user_f",
      organizationId: "org_1",
      isActive: true,
    };

    await expect(
      submitFaultReport(
        {
          locationId: "loc_ktxa",
          issueTypeId: "it_power",
          description: "",
          assetIds: [],
          bulkItems: [{ categoryId: "cat_chair", quantity: 1 }],
          attachments: [],
          source: "WEB",
          honeypot: "",
        },
        { user: userF, deviceHash: "dev_user" },
        store
      )
    ).rejects.toThrow("Bạn không có quyền báo hỏng trong phạm vi phòng này.");
  });

  it("5. Báo hỏng BULK không được vượt quá tổng số lượng hiện có trong phòng", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);
    const userF: AuthUserContext = {
      id: "user_f",
      organizationId: "org_1",
      isActive: true,
    };

    await expect(
      submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_power",
          description: "",
          assetIds: [],
          bulkItems: [{ categoryId: "cat_chair", quantity: 19 }], // 2 + 19 > 20
          attachments: [],
          source: "WEB",
          honeypot: "",
        },
        { user: userF, deviceHash: "dev_user" },
        store
      )
    ).rejects.toThrow("Tổng số lượng hỏng vượt quá tổng số lượng hiện có trong phòng.");
  });

  it("6. Báo cáo 120 máy trong một lần chạy thành công và kích hoạt cảnh báo ngưỡng", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);
    const userF: AuthUserContext = {
      id: "user_f",
      organizationId: "org_1",
      isActive: true,
    };

    const res = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Mất điện toàn phòng",
        assetIds: db.assets.map((a) => a.id),
        bulkItems: [],
        attachments: [],
        source: "WEB",
        honeypot: "",
      },
      { user: userF, deviceHash: "dev_user" },
      store
    );

    expect(res.trust).toBe("VERIFIED");
    expect(res.affectedAssetCount).toBe(120);
    expect(res.thresholdAlert).toBe(true);
    expect(res.availableCount).toBe(0);
    expect(db.assets.every((a) => a.status === "FAULTY")).toBe(true);
  });

  it("7. Sơ đồ chỗ ngồi từ chối gán hai máy vào cùng một ô", () => {
    const parsed = updateSeatLayoutSchema.safeParse({
      locationId: "loc_f209",
      rows: 4,
      cols: 30,
      orientation: "FRONT_TO_BACK",
      isEstimated: true,
      positions: [
        { assetId: "asset_1", rowIndex: 1, colIndex: 1 },
        { assetId: "asset_2", rowIndex: 1, colIndex: 1 },
      ],
    });
    expect(parsed.success).toBe(false);
  });
});
