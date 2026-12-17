import { describe, expect, it } from "vitest";
import {
  submitFaultReport,
  type BlobUploadRecord,
  type FaultAssetRecord,
  type FaultLocationRecord,
  type FaultReportRecord,
  type FaultReportStore,
  type FaultStockRecord,
  type FaultStoreTx,
} from "../service";
import { updateRoomThresholdSchema, updateSeatLayoutSchema } from "../schema";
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
  blobUploads: BlobUploadRecord[];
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
        async acquireLocationFaultLock() {
          // No-op cho in-memory store
        },
        async findLocationById(locationId) {
          return db.locations.find((l) => l.id === locationId) ?? null;
        },
        async findReportByIdempotencyKey(organizationId, idempotencyKey) {
          return (
            db.reports.find(
              (r) =>
                r.organizationId === organizationId &&
                r.idempotencyKey === idempotencyKey
            ) ?? null
          );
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
        async findAvailableBlobUploads({ organizationId, deviceHash, uploadIds }) {
          return db.blobUploads.filter(
            (b) =>
              b.organizationId === organizationId &&
              b.deviceHash === deviceHash &&
              uploadIds.includes(b.id) &&
              b.usedAt === null
          );
        },
        async markBlobUploadsUsed(uploadIds, usedAt) {
          for (const b of db.blobUploads) {
            if (uploadIds.includes(b.id) && b.usedAt === null) {
              b.usedAt = usedAt;
            }
          }
        },
        async getCorroborateConfig() {
          return { thresholdDevices: 3, minDistinctIps: 2, windowHours: 24 };
        },
        async getAnonymousFaultLimits() {
          return { maxAssets: 10, maxBulkItems: 5 };
        },
        async findDuplicateAnonymousReport(params) {
          const candidates = db.reports.filter(
            (r) =>
              r.organizationId === params.organizationId &&
              r.locationId === params.locationId &&
              r.deviceHash === params.deviceHash &&
              r.issueTypeId === params.issueTypeId &&
              r.createdAt >= params.since &&
              r.status !== "FIXED" &&
              r.status !== "REJECTED" &&
              (r.trust === "UNVERIFIED" || r.trust === "CORROBORATED")
          );
          if (candidates.length === 0) return null;

          const coveredAssetSet = new Set<string>();
          const coveredBulkQuantities = new Map<string, number>();

          for (const rep of candidates) {
            const items = db.reportItems.filter((i) => i.reportId === rep.id);
            for (const item of items) {
              if (item.assetId) {
                coveredAssetSet.add(item.assetId);
              } else {
                const prev = coveredBulkQuantities.get(item.categoryId) ?? 0;
                if (item.quantity > prev) {
                  coveredBulkQuantities.set(item.categoryId, item.quantity);
                }
              }
            }
          }

          const latest = candidates[candidates.length - 1];
          return {
            existingReportId: latest.id,
            existingTrust: latest.trust,
            existingStatus: latest.status,
            existingDescription: latest.description,
            coveredAssetIds: Array.from(coveredAssetSet),
            coveredBulkQuantities,
          };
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
            ipHash: params.ipHash,
            idempotencyKey: params.idempotencyKey,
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
          const updated: Array<{ id: string; categoryId: string }> = [];
          for (const a of db.assets) {
            if (
              a.organizationId === organizationId &&
              assetIds.includes(a.id) &&
              a.status === fromStatus
            ) {
              a.status = toStatus;
              updated.push({ id: a.id, categoryId: a.categoryId });
            }
          }
          return updated;
        },
        async updateStockBrokenQuantityObserved({ stockId, observedBrokenCount }) {
          const s = db.stocks.find((st) => st.id === stockId);
          if (!s || s.brokenQuantity >= s.quantity || observedBrokenCount > s.quantity) {
            return 0;
          }
          s.brokenQuantity = Math.max(s.brokenQuantity, observedBrokenCount);
          return 1;
        },
        async createAssetMovements(movements) {
          for (const m of movements) {
            if (!m.performedById) continue;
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
            ipHash: string | null;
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
                ipHash: rep.ipHash,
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
            ipHash: string | null;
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
                ipHash: rep.ipHash,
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
        async countActiveSerializedAssetsByCategory(
          organizationId,
          locationId,
          categoryId
        ) {
          return db.assets.filter(
            (a) =>
              a.organizationId === organizationId &&
              a.locationId === locationId &&
              a.categoryId === categoryId &&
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
        minAvailableCategoryId: "cat_pc",
      },
      {
        id: "loc_ktxa",
        organizationId: "org_1",
        code: "KTX-A",
        name: "Ký túc xá A",
        status: "ACTIVE",
        minAvailableThreshold: null,
        minAvailableCategoryId: null,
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
    blobUploads: [
      {
        id: "blob_1",
        organizationId: "org_1",
        blobUrl: "https://blob.vercel-storage.com/org_1/faults/a.jpg",
        pathname: "org_1/faults/a.jpg",
        sizeBytes: 50000,
        contentType: "image/jpeg",
        deviceHash: "dev_1",
        usedAt: null,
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

describe("Stage 2B + Part 0: Fault Reporting & Seat Layout", () => {
  it("0.1a: 3 thiết bị cùng 1 ip_hash (hoặc IP dự phòng null) KHÔNG đủ để đồng thuận", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    for (const dev of ["dev_1", "dev_2", "dev_3"]) {
      await submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_power",
          description: "",
          assetIds: ["asset_1"],
          bulkItems: [],
          attachmentIds: [],
          source: "QR",
          honeypot: "",
        },
        { user: null, deviceHash: dev, ipHash: "ip_same" },
        store
      );
    }

    expect(db.assets[0].status).toBe("ACTIVE");
    expect(db.reports.every((r) => r.trust === "UNVERIFIED")).toBe(true);
  });

  it("0.1b: 3 thiết bị khác nhau với >= 2 ip_hash tin cậy sẽ đồng thuận (CORROBORATED)", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );
    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_screen",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_2", ipHash: "ip_1" },
      store
    );
    const res3 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_3", ipHash: "ip_2" },
      store
    );

    expect(res3.trust).toBe("CORROBORATED");
    expect(res3.corroborated).toBe(true);
    expect(db.assets[0].status).toBe("FAULTY");
  });

  it("0.3: BULK cập nhật theo tổng số đang hỏng quan sát được (GREATEST), không cộng dồn phình số", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);
    const userF: AuthUserContext = {
      id: "user_f",
      organizationId: "org_1",
      isActive: true,
    };

    // Hiện tại brokenQuantity = 2. Báo cáo quan sát 5 ghế hỏng -> thành 5 (không phải 2 + 5 = 7)
    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "5 ghế gãy",
        assetIds: [],
        bulkItems: [{ categoryId: "cat_chair", quantity: 5 }],
        attachmentIds: [],
        source: "WEB",
        honeypot: "",
      },
      { user: userF, deviceHash: "dev_user" },
      store
    );
    expect(db.stocks[0].brokenQuantity).toBe(5);

    // Báo cáo lại 4 ghế hỏng -> vẫn giữ 5 (GREATEST(5, 4) = 5)
    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_screen",
        description: "4 ghế gãy",
        assetIds: [],
        bulkItems: [{ categoryId: "cat_chair", quantity: 4 }],
        attachmentIds: [],
        source: "WEB",
        honeypot: "",
      },
      { user: userF, deviceHash: "dev_user" },
      store
    );
    expect(db.stocks[0].brokenQuantity).toBe(5);

    // Báo cáo 21 > quantity (20) bị từ chối rõ ràng
    await expect(
      submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_power",
          description: "",
          assetIds: [],
          bulkItems: [{ categoryId: "cat_chair", quantity: 21 }],
          attachmentIds: [],
          source: "WEB",
          honeypot: "",
        },
        { user: userF, deviceHash: "dev_user" },
        store
      )
    ).rejects.toThrow(
      "Số lượng đang hỏng báo cáo vượt quá tổng số lượng hiện có trong phòng."
    );
  });

  it("0.5: Báo cáo ẩn danh vượt quá 10 máy bị từ chối với lỗi 400", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    await expect(
      submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_power",
          description: "",
          assetIds: db.assets.slice(0, 11).map((a) => a.id),
          bulkItems: [],
          attachmentIds: [],
          source: "QR",
          honeypot: "",
        },
        { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
        store
      )
    ).rejects.toThrow("Báo hỏng chưa xác thực chỉ cho phép tối đa 10 thiết bị");
  });

  it("0.6: Người đăng nhập cùng tổ chức ngoài phạm vi fault.report vẫn gửi được dạng UNVERIFIED và gắn reporterUserId", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);
    const userF: AuthUserContext = {
      id: "user_f",
      organizationId: "org_1",
      isActive: true,
    };

    const res = await submitFaultReport(
      {
        locationId: "loc_ktxa",
        issueTypeId: "it_power",
        description: "Báo hộ KTX-A",
        assetIds: [],
        bulkItems: [{ categoryId: "cat_chair", quantity: 1 }],
        attachmentIds: [],
        source: "WEB",
        honeypot: "",
      },
      { user: userF, deviceHash: "dev_user", ipHash: "ip_1" },
      store
    ).catch((e) => e);

    // loc_ktxa không có stock cat_chair trong seed, thêm stock để kiểm tra nhánh UNVERIFIED
    expect(res).toBeInstanceOf(Error);

    db.stocks.push({
      id: "stock_ktxa_chair",
      organizationId: "org_1",
      locationId: "loc_ktxa",
      categoryId: "cat_chair",
      quantity: 10,
      brokenQuantity: 0,
    });

    const okRes = await submitFaultReport(
      {
        locationId: "loc_ktxa",
        issueTypeId: "it_power",
        description: "Báo hộ KTX-A",
        assetIds: [],
        bulkItems: [{ categoryId: "cat_chair", quantity: 2 }],
        attachmentIds: [],
        source: "WEB",
        honeypot: "",
      },
      { user: userF, deviceHash: "dev_user", ipHash: "ip_1" },
      store
    );

    expect(okRes.trust).toBe("UNVERIFIED");
    expect(db.reports[0].reporterUserId).toBe("user_f");
    expect(db.stocks[1].brokenQuantity).toBe(0);
  });

  it("0.7: Idempotency key gửi lại trả về báo cáo cũ, không tạo bản ghi mới", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    const first = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Mất nguồn",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: [],
        idempotencyKey: "idem_key_12345678",
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );

    const second = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "Mất nguồn",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: [],
        idempotencyKey: "idem_key_12345678",
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );

    expect(second.deduplicated).toBe(true);
    expect(second.reportId).toBe(first.reportId);
    expect(db.reports.length).toBe(1);
  });

  it("0.8: Chỉ chấp nhận blob_uploads hợp lệ của đúng device_hash và chưa sử dụng; từ chối dùng lại", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    await expect(
      submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_power",
          description: "",
          assetIds: ["asset_1"],
          bulkItems: [],
          attachmentIds: ["blob_fake"],
          source: "QR",
          honeypot: "",
        },
        { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
        store
      )
    ).rejects.toThrow("Ảnh đính kèm không hợp lệ hoặc đã được sử dụng.");

    // Dùng blob_1 hợp lệ
    await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "",
        assetIds: ["asset_1"],
        bulkItems: [],
        attachmentIds: ["blob_1"],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );

    expect(db.blobUploads[0].usedAt).not.toBeNull();

    // Dùng lại blob_1 lần nữa bị từ chối
    await expect(
      submitFaultReport(
        {
          locationId: "loc_f209",
          issueTypeId: "it_screen",
          description: "",
          assetIds: ["asset_2"],
          bulkItems: [],
          attachmentIds: ["blob_1"],
          source: "QR",
          honeypot: "",
        },
        { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
        store
      )
    ).rejects.toThrow("Ảnh đính kèm không hợp lệ hoặc đã được sử dụng.");
  });

  it("0.9: Đặt ngưỡng cảnh báo phòng mà thiếu loại tài sản bị từ chối ở schema", () => {
    const invalid = updateRoomThresholdSchema.safeParse({
      locationId: "loc_f209",
      minAvailableThreshold: 100,
      minAvailableCategoryId: null,
    });
    expect(invalid.success).toBe(false);
  });

  it("0.11: Cùng thiết bị báo máy 1-10 rồi báo 5-15 cùng lỗi thì máy 11-15 vẫn được ghi nhận", async () => {
    const db = seedBaseDb();
    const store = createInMemoryFaultStore(db);

    const first10 = db.assets.slice(0, 10).map((a) => a.id);
    const nextRange = db.assets.slice(4, 14).map((a) => a.id); // 5..14 (10 máy)

    const r1 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "1-10",
        assetIds: first10,
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );

    const r2 = await submitFaultReport(
      {
        locationId: "loc_f209",
        issueTypeId: "it_power",
        description: "5-14",
        assetIds: nextRange,
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "dev_1", ipHash: "ip_1" },
      store
    );

    expect(r1.deduplicated).toBe(false);
    expect(r2.deduplicated).toBe(false);
    expect(r2.reportId).not.toBe(r1.reportId);

    const r2Items = db.reportItems.filter((i) => i.reportId === r2.reportId);
    expect(r2Items.map((i) => i.assetId)).toEqual([
      "asset_11",
      "asset_12",
      "asset_13",
      "asset_14",
    ]);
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
