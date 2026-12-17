import type { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  checkPublicFaultRateLimits,
  getRateLimitConfig,
  type RateLimitConfig,
} from "@/lib/rate-limit";
import {
  can,
  createPrismaScopeStore,
  scopedLocationFilter,
  type AuthScopeStore,
  type AuthUserContext,
} from "@/modules/auth/service";
import {
  resolveFaultGroupSchema,
  submitFaultReportSchema,
  updateFaultStatusSchema,
  updateRoomThresholdSchema,
  updateSeatLayoutSchema,
  type ResolveFaultGroupInput,
  type SubmitFaultReportInput,
  type UpdateFaultStatusInput,
  type UpdateRoomThresholdInput,
  type UpdateSeatLayoutInput,
} from "./schema";

export class MaintenanceServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "MAINTENANCE_ERROR") {
    super(message);
    this.name = "MaintenanceServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CorroborateConfig {
  thresholdDevices: number;
  windowHours: number;
}

export const DEFAULT_CORROBORATE_CONFIG: CorroborateConfig = {
  thresholdDevices: 3,
  windowHours: 24,
};

export interface FaultLocationRecord {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  status: string;
  minAvailableThreshold: number | null;
}

export interface FaultAssetRecord {
  id: string;
  organizationId: string;
  locationId: string;
  categoryId: string;
  assetCode: string;
  name: string;
  status: string;
}

export interface FaultStockRecord {
  id: string;
  organizationId: string;
  locationId: string;
  categoryId: string;
  quantity: number;
  brokenQuantity: number;
}

export interface FaultReportRecord {
  id: string;
  organizationId: string;
  locationId: string;
  reporterUserId: string | null;
  deviceHash: string;
  issueTypeId: string;
  description: string;
  trust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
  status: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
  source: "QR" | "WEB" | "CHAT_FUTURE";
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
}

export interface FaultReportItemRecord {
  id: string;
  organizationId: string;
  reportId: string;
  assetId: string | null;
  categoryId: string;
  quantity: number;
}

export interface FaultStoreTx {
  scopeStore: AuthScopeStore;
  findLocationById(locationId: string): Promise<FaultLocationRecord | null>;
  findIssueTypeById(
    organizationId: string,
    issueTypeId: string
  ): Promise<{ id: string; code: string; name: string; isActive: boolean } | null>;
  findAssetsInLocation(
    organizationId: string,
    locationId: string,
    assetIds: string[]
  ): Promise<FaultAssetRecord[]>;
  findStocksInLocation(
    organizationId: string,
    locationId: string,
    categoryIds: string[]
  ): Promise<FaultStockRecord[]>;
  getCorroborateConfig(organizationId: string): Promise<CorroborateConfig>;
  findDuplicateAnonymousReport(params: {
    organizationId: string;
    locationId: string;
    deviceHash: string;
    issueTypeId: string;
    since: Date;
    assetIds: string[];
    bulkCategoryIds: string[];
  }): Promise<FaultReportRecord | null>;
  updateReportDescription(reportId: string, description: string): Promise<void>;
  createFaultReport(params: {
    organizationId: string;
    locationId: string;
    reporterUserId: string | null;
    deviceHash: string;
    issueTypeId: string;
    description: string;
    trust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
    status: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
    source: "QR" | "WEB" | "CHAT_FUTURE";
    items: Array<{ assetId: string | null; categoryId: string; quantity: number }>;
    attachments: Array<{ blobUrl: string; sizeBytes: number; contentType: string }>;
  }): Promise<FaultReportRecord>;
  updateAssetsStatus(params: {
    organizationId: string;
    assetIds: string[];
    fromStatus: string;
    toStatus: string;
  }): Promise<number>;
  incrementStockBrokenQuantity(params: {
    stockId: string;
    delta: number;
  }): Promise<void>;
  createAssetMovements(
    movements: Array<{
      organizationId: string;
      assetId: string;
      categoryId: string;
      fromLocationId: string;
      toLocationId: string;
      movementType: string;
      performedById: string | null;
      reason: string;
    }>
  ): Promise<void>;
  findRecentAnonymousReportsForAssets(params: {
    organizationId: string;
    locationId: string;
    assetIds: string[];
    since: Date;
  }): Promise<
    Array<{
      reportId: string;
      deviceHash: string;
      trust: string;
      assetId: string;
    }>
  >;
  findRecentAnonymousReportsForCategories(params: {
    organizationId: string;
    locationId: string;
    categoryIds: string[];
    since: Date;
  }): Promise<
    Array<{
      reportId: string;
      deviceHash: string;
      trust: string;
      categoryId: string;
      quantity: number;
    }>
  >;
  upgradeReportsToCorroborated(reportIds: string[]): Promise<void>;
  countActiveSerializedAssets(
    organizationId: string,
    locationId: string
  ): Promise<number>;
  writeAuditLog(params: {
    organizationId: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    beforeData?: unknown;
    afterData?: unknown;
  }): Promise<void>;
}

export interface FaultReportStore {
  checkPublicRateLimit?(params: {
    organizationId: string;
    headersList: { get(name: string): string | null };
    deviceHash: string;
    locationId: string;
  }): Promise<{ allowed: boolean; reason?: string }>;
  runInTransaction<T>(fn: (tx: FaultStoreTx) => Promise<T>): Promise<T>;
}

export interface SubmitFaultReportContext {
  user: AuthUserContext | null;
  deviceHash: string;
  headersList?: { get(name: string): string | null };
  now?: Date;
}

export interface SubmitFaultReportResult {
  reportId: string;
  trust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
  status: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
  deduplicated: boolean;
  corroborated: boolean;
  thresholdAlert: boolean;
  affectedAssetCount: number;
  availableCount: number | null;
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const item of b) {
    if (!setA.has(item)) return false;
  }
  return true;
}

export function createPrismaFaultStore(): FaultReportStore {
  return {
    async checkPublicRateLimit({ organizationId, headersList, deviceHash, locationId }) {
      const config: RateLimitConfig = await getRateLimitConfig(organizationId);
      return checkPublicFaultRateLimits({
        headersList,
        deviceHash,
        targetKey: `loc:${locationId}`,
        config,
      });
    },
    async runInTransaction<T>(fn: (tx: FaultStoreTx) => Promise<T>): Promise<T> {
      return prisma.$transaction(
        async (prismaTx) => {
          const scopeStore = createPrismaScopeStore(prismaTx);
          const tx: FaultStoreTx = {
            scopeStore,
            async findLocationById(locationId) {
              return prismaTx.location.findUnique({
                where: { id: locationId },
                select: {
                  id: true,
                  organizationId: true,
                  code: true,
                  name: true,
                  status: true,
                  minAvailableThreshold: true,
                },
              });
            },
            async findIssueTypeById(organizationId, issueTypeId) {
              return prismaTx.issueType.findFirst({
                where: { id: issueTypeId, organizationId },
                select: { id: true, code: true, name: true, isActive: true },
              });
            },
            async findAssetsInLocation(organizationId, locationId, assetIds) {
              if (assetIds.length === 0) return [];
              return prismaTx.asset.findMany({
                where: {
                  organizationId,
                  locationId,
                  id: { in: assetIds },
                },
                select: {
                  id: true,
                  organizationId: true,
                  locationId: true,
                  categoryId: true,
                  assetCode: true,
                  name: true,
                  status: true,
                },
              });
            },
            async findStocksInLocation(organizationId, locationId, categoryIds) {
              if (categoryIds.length === 0) return [];
              return prismaTx.assetStock.findMany({
                where: {
                  organizationId,
                  locationId,
                  categoryId: { in: categoryIds },
                },
                select: {
                  id: true,
                  organizationId: true,
                  locationId: true,
                  categoryId: true,
                  quantity: true,
                  brokenQuantity: true,
                },
              });
            },
            async getCorroborateConfig(organizationId) {
              const row = await prismaTx.appSetting.findUnique({
                where: {
                  organizationId_key: {
                    organizationId,
                    key: "corroborate_config",
                  },
                },
              });
              const val = (row?.value ?? {}) as Partial<CorroborateConfig>;
              return {
                thresholdDevices:
                  typeof val.thresholdDevices === "number" && val.thresholdDevices >= 1
                    ? val.thresholdDevices
                    : DEFAULT_CORROBORATE_CONFIG.thresholdDevices,
                windowHours:
                  typeof val.windowHours === "number" && val.windowHours >= 1
                    ? val.windowHours
                    : DEFAULT_CORROBORATE_CONFIG.windowHours,
              };
            },
            async findDuplicateAnonymousReport(params) {
              const candidates = await prismaTx.faultReport.findMany({
                where: {
                  organizationId: params.organizationId,
                  locationId: params.locationId,
                  deviceHash: params.deviceHash,
                  issueTypeId: params.issueTypeId,
                  createdAt: { gte: params.since },
                  status: { in: ["NEW", "ACKNOWLEDGED"] },
                  trust: { in: ["UNVERIFIED", "CORROBORATED"] },
                },
                include: {
                  items: {
                    select: { assetId: true, categoryId: true },
                  },
                },
                orderBy: { createdAt: "desc" },
                take: 10,
              });

              for (const c of candidates) {
                const cAssets = c.items
                  .map((i) => i.assetId)
                  .filter((id): id is string => Boolean(id));
                const cBulkCats = c.items
                  .filter((i) => i.assetId === null)
                  .map((i) => i.categoryId);
                if (
                  sameIdSet(cAssets, params.assetIds) &&
                  sameIdSet(cBulkCats, params.bulkCategoryIds)
                ) {
                  return c;
                }
              }
              return null;
            },
            async updateReportDescription(reportId, description) {
              await prismaTx.faultReport.update({
                where: { id: reportId },
                data: { description },
              });
            },
            async createFaultReport(params) {
              const created = await prismaTx.faultReport.create({
                data: {
                  organizationId: params.organizationId,
                  locationId: params.locationId,
                  reporterUserId: params.reporterUserId,
                  deviceHash: params.deviceHash,
                  issueTypeId: params.issueTypeId,
                  description: params.description,
                  trust: params.trust,
                  status: params.status,
                  source: params.source,
                },
              });

              if (params.items.length > 0) {
                await prismaTx.faultReportItem.createMany({
                  data: params.items.map((item) => ({
                    organizationId: params.organizationId,
                    reportId: created.id,
                    assetId: item.assetId,
                    categoryId: item.categoryId,
                    quantity: item.quantity,
                  })),
                });
              }

              if (params.attachments.length > 0) {
                await prismaTx.faultAttachment.createMany({
                  data: params.attachments.map((att) => ({
                    organizationId: params.organizationId,
                    reportId: created.id,
                    blobUrl: att.blobUrl,
                    sizeBytes: att.sizeBytes,
                    contentType: att.contentType,
                  })),
                });
              }

              return created;
            },
            async updateAssetsStatus(params) {
              if (params.assetIds.length === 0) return 0;
              const result = await prismaTx.asset.updateMany({
                where: {
                  organizationId: params.organizationId,
                  id: { in: params.assetIds },
                  status: params.fromStatus,
                },
                data: { status: params.toStatus },
              });
              return result.count;
            },
            async incrementStockBrokenQuantity(params) {
              await prismaTx.assetStock.update({
                where: { id: params.stockId },
                data: {
                  brokenQuantity: { increment: params.delta },
                },
              });
            },
            async createAssetMovements(movements) {
              const valid = movements.filter(
                (m): m is typeof m & { performedById: string } =>
                  Boolean(m.performedById)
              );
              if (valid.length === 0) return;
              await prismaTx.assetMovement.createMany({
                data: valid.map((m) => ({
                  organizationId: m.organizationId,
                  assetId: m.assetId,
                  categoryId: m.categoryId,
                  fromLocationId: m.fromLocationId,
                  toLocationId: m.toLocationId,
                  movementType: m.movementType,
                  performedById: m.performedById,
                  reason: m.reason,
                })),
              });
            },
            async findRecentAnonymousReportsForAssets(params) {
              if (params.assetIds.length === 0) return [];
              const items = await prismaTx.faultReportItem.findMany({
                where: {
                  organizationId: params.organizationId,
                  assetId: { in: params.assetIds },
                  report: {
                    locationId: params.locationId,
                    createdAt: { gte: params.since },
                    trust: { in: ["UNVERIFIED", "CORROBORATED"] },
                    status: { not: "REJECTED" },
                  },
                },
                select: {
                  assetId: true,
                  report: {
                    select: {
                      id: true,
                      deviceHash: true,
                      trust: true,
                    },
                  },
                },
              });

              return items
                .filter((i): i is typeof i & { assetId: string } => i.assetId !== null)
                .map((i) => ({
                  reportId: i.report.id,
                  deviceHash: i.report.deviceHash,
                  trust: i.report.trust,
                  assetId: i.assetId,
                }));
            },
            async findRecentAnonymousReportsForCategories(params) {
              if (params.categoryIds.length === 0) return [];
              const items = await prismaTx.faultReportItem.findMany({
                where: {
                  organizationId: params.organizationId,
                  assetId: null,
                  categoryId: { in: params.categoryIds },
                  report: {
                    locationId: params.locationId,
                    createdAt: { gte: params.since },
                    trust: { in: ["UNVERIFIED", "CORROBORATED"] },
                    status: { not: "REJECTED" },
                  },
                },
                select: {
                  categoryId: true,
                  quantity: true,
                  report: {
                    select: {
                      id: true,
                      deviceHash: true,
                      trust: true,
                    },
                  },
                },
              });

              return items.map((i) => ({
                reportId: i.report.id,
                deviceHash: i.report.deviceHash,
                trust: i.report.trust,
                categoryId: i.categoryId,
                quantity: i.quantity,
              }));
            },
            async upgradeReportsToCorroborated(reportIds) {
              if (reportIds.length === 0) return;
              await prismaTx.faultReport.updateMany({
                where: {
                  id: { in: reportIds },
                  trust: "UNVERIFIED",
                },
                data: { trust: "CORROBORATED" },
              });
            },
            async countActiveSerializedAssets(organizationId, locationId) {
              return prismaTx.asset.count({
                where: {
                  organizationId,
                  locationId,
                  status: "ACTIVE",
                },
              });
            },
            async writeAuditLog(params) {
              await recordAuditLog(
                {
                  organizationId: params.organizationId,
                  actorId: params.actorId,
                  action: params.action,
                  entityType: params.entityType,
                  entityId: params.entityId,
                  beforeData: params.beforeData as Prisma.InputJsonValue | undefined,
                  afterData: params.afterData as Prisma.InputJsonValue | undefined,
                },
                prismaTx
              );
            },
          };

          return fn(tx);
        },
        { maxWait: 5000, timeout: 15000 }
      );
    },
  };
}

/**
 * Gửi báo cáo sự cố/hỏng hóc (hỗ trợ cả người đăng nhập lẫn báo hỏng ẩn danh qua QR).
 * - Đăng nhập có `fault.report`: trust = VERIFIED, chuyển ACTIVE -> FAULTY ngay trong cùng transaction.
 * - Ẩn danh: qua rate limit + honeypot, trust = UNVERIFIED, chống trùng trong 24h,
 *   tự động CORROBORATED và đổi trạng thái khi đủ N thiết bị khác nhau trong cửa sổ thời gian.
 */
export async function submitFaultReport(
  rawInput: SubmitFaultReportInput,
  context: SubmitFaultReportContext,
  store: FaultReportStore = createPrismaFaultStore()
): Promise<SubmitFaultReportResult> {
  const input = submitFaultReportSchema.parse(rawInput);

  if (input.honeypot && input.honeypot.trim().length > 0) {
    throw new MaintenanceServiceError(
      "Yêu cầu không hợp lệ.",
      400,
      "HONEYPOT_TRIGGERED"
    );
  }

  const maxAttachments = context.user ? 3 : 1;
  if (input.attachments.length > maxAttachments) {
    throw new MaintenanceServiceError(
      context.user
        ? "Mỗi báo cáo chỉ đính kèm tối đa 3 ảnh."
        : "Báo hỏng ẩn danh chỉ đính kèm tối đa 1 ảnh.",
      400,
      "TOO_MANY_ATTACHMENTS"
    );
  }

  const uniqueAssetIds = Array.from(new Set(input.assetIds));
  const mergedBulkMap = new Map<string, number>();
  for (const item of input.bulkItems) {
    mergedBulkMap.set(
      item.categoryId,
      (mergedBulkMap.get(item.categoryId) ?? 0) + item.quantity
    );
  }
  const bulkItems = Array.from(mergedBulkMap.entries()).map(
    ([categoryId, quantity]) => ({ categoryId, quantity })
  );
  const bulkCategoryIds = bulkItems.map((b) => b.categoryId);

  const now = context.now ?? new Date();

  if (!context.user && context.headersList && store.checkPublicRateLimit) {
    const preLocationCheck = await store.runInTransaction((tx) =>
      tx.findLocationById(input.locationId)
    );
    if (!preLocationCheck) {
      throw new MaintenanceServiceError(
        "Không tìm thấy phòng/vị trí cần báo hỏng.",
        404,
        "LOCATION_NOT_FOUND"
      );
    }
    const rl = await store.checkPublicRateLimit({
      organizationId: preLocationCheck.organizationId,
      headersList: context.headersList,
      deviceHash: context.deviceHash,
      locationId: input.locationId,
    });
    if (!rl.allowed) {
      throw new MaintenanceServiceError(
        rl.reason ?? "Quá nhiều yêu cầu báo hỏng, vui lòng thử lại sau.",
        429,
        "RATE_LIMITED"
      );
    }
  }

  return store.runInTransaction(async (tx) => {
    const location = await tx.findLocationById(input.locationId);
    if (!location) {
      throw new MaintenanceServiceError(
        "Không tìm thấy phòng/vị trí cần báo hỏng.",
        404,
        "LOCATION_NOT_FOUND"
      );
    }

    if (context.user && location.organizationId !== context.user.organizationId) {
      throw new MaintenanceServiceError(
        "Phòng/vị trí không thuộc tổ chức của bạn.",
        403,
        "CROSS_ORG_FORBIDDEN"
      );
    }

    const orgId = location.organizationId;

    if (context.user) {
      const allowed = await can(
        context.user,
        "fault.report",
        location.id,
        tx.scopeStore
      );
      if (!allowed) {
        throw new MaintenanceServiceError(
          "Bạn không có quyền báo hỏng trong phạm vi phòng này.",
          403,
          "FORBIDDEN"
        );
      }
    }

    const issueType = await tx.findIssueTypeById(orgId, input.issueTypeId);
    if (!issueType || !issueType.isActive) {
      throw new MaintenanceServiceError(
        "Loại lỗi không tồn tại hoặc đã ngừng sử dụng.",
        400,
        "INVALID_ISSUE_TYPE"
      );
    }

    const assets = await tx.findAssetsInLocation(orgId, location.id, uniqueAssetIds);
    if (assets.length !== uniqueAssetIds.length) {
      throw new MaintenanceServiceError(
        "Một hoặc nhiều thiết bị không thuộc phòng đã chọn hoặc không tồn tại.",
        400,
        "INVALID_ASSETS"
      );
    }

    const stocks = await tx.findStocksInLocation(orgId, location.id, bulkCategoryIds);
    const stockByCategory = new Map(stocks.map((s) => [s.categoryId, s]));
    for (const item of bulkItems) {
      const stock = stockByCategory.get(item.categoryId);
      if (!stock) {
        throw new MaintenanceServiceError(
          "Loại tài sản số lượng chưa được khai báo trong phòng này.",
          400,
          "STOCK_NOT_FOUND"
        );
      }
      if (item.quantity > stock.quantity) {
        throw new MaintenanceServiceError(
          "Số lượng báo hỏng vượt quá tổng số lượng hiện có trong phòng.",
          400,
          "BULK_EXCEEDS_QUANTITY"
        );
      }
      if (context.user && stock.brokenQuantity + item.quantity > stock.quantity) {
        throw new MaintenanceServiceError(
          "Tổng số lượng hỏng vượt quá tổng số lượng hiện có trong phòng.",
          400,
          "BULK_EXCEEDS_QUANTITY"
        );
      }
    }

    const corroborateConfig = await tx.getCorroborateConfig(orgId);
    const windowSince = new Date(
      now.getTime() - corroborateConfig.windowHours * 60 * 60 * 1000
    );

    // Chống trùng cho báo hỏng ẩn danh: cùng thiết bị + cùng đối tượng + cùng loại lỗi trong 24h
    if (!context.user) {
      const duplicate = await tx.findDuplicateAnonymousReport({
        organizationId: orgId,
        locationId: location.id,
        deviceHash: context.deviceHash,
        issueTypeId: issueType.id,
        since: windowSince,
        assetIds: uniqueAssetIds,
        bulkCategoryIds,
      });

      if (duplicate) {
        if (input.description && input.description !== duplicate.description) {
          const mergedDesc = [duplicate.description, input.description]
            .filter(Boolean)
            .join(" | ")
            .slice(0, 500);
          await tx.updateReportDescription(duplicate.id, mergedDesc);
        }
        return {
          reportId: duplicate.id,
          trust: duplicate.trust,
          status: duplicate.status,
          deduplicated: true,
          corroborated: false,
          thresholdAlert: false,
          affectedAssetCount: 0,
          availableCount: null,
        };
      }
    }

    const initialTrust = context.user ? "VERIFIED" : "UNVERIFIED";
    const itemsToCreate: Array<{
      assetId: string | null;
      categoryId: string;
      quantity: number;
    }> = [
      ...assets.map((a) => ({
        assetId: a.id,
        categoryId: a.categoryId,
        quantity: 1,
      })),
      ...bulkItems.map((b) => ({
        assetId: null,
        categoryId: b.categoryId,
        quantity: b.quantity,
      })),
    ];

    const createdReport = await tx.createFaultReport({
      organizationId: orgId,
      locationId: location.id,
      reporterUserId: context.user ? context.user.id : null,
      deviceHash: context.deviceHash,
      issueTypeId: issueType.id,
      description: input.description,
      trust: initialTrust,
      status: "NEW",
      source: input.source,
      items: itemsToCreate,
      attachments: input.attachments,
    });

    let finalTrust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED" =
      initialTrust;
    let corroborated = false;
    let affectedAssetCount = 0;

    if (initialTrust === "VERIFIED") {
      // Nhánh đã đăng nhập: cập nhật ACTIVE -> FAULTY và broken_quantity ngay
      const activeAssets = assets.filter((a) => a.status === "ACTIVE");
      const activeAssetIds = activeAssets.map((a) => a.id);

      if (activeAssetIds.length > 0) {
        affectedAssetCount = await tx.updateAssetsStatus({
          organizationId: orgId,
          assetIds: activeAssetIds,
          fromStatus: "ACTIVE",
          toStatus: "FAULTY",
        });

        await tx.createAssetMovements(
          activeAssets.map((asset) => ({
            organizationId: orgId,
            assetId: asset.id,
            categoryId: asset.categoryId,
            fromLocationId: location.id,
            toLocationId: location.id,
            movementType: "FAULT_REPORTED",
            performedById: context.user ? context.user.id : null,
            reason: `Báo hỏng xác thực (${issueType.name})`,
          }))
        );
      }

      for (const item of bulkItems) {
        const stock = stockByCategory.get(item.categoryId);
        if (stock) {
          await tx.incrementStockBrokenQuantity({
            stockId: stock.id,
            delta: item.quantity,
          });
        }
      }

      await tx.writeAuditLog({
        organizationId: orgId,
        actorId: context.user ? context.user.id : null,
        action: "SUBMIT_FAULT_REPORT",
        entityType: "FAULT_REPORT",
        entityId: createdReport.id,
        afterData: {
          locationId: location.id,
          trust: "VERIFIED",
          issueTypeCode: issueType.code,
          assetCount: uniqueAssetIds.length,
          bulkItemCount: bulkItems.length,
        },
      });
    } else {
      // Nhánh ẩn danh: kiểm tra ngưỡng đồng thuận N thiết bị khác nhau trong cửa sổ thời gian
      const recentAssetReports = await tx.findRecentAnonymousReportsForAssets({
        organizationId: orgId,
        locationId: location.id,
        assetIds: uniqueAssetIds,
        since: windowSince,
      });

      const devicesByAsset = new Map<string, Set<string>>();
      const unverifiedReportIdsByAsset = new Map<string, Set<string>>();

      for (const row of recentAssetReports) {
        if (!devicesByAsset.has(row.assetId)) {
          devicesByAsset.set(row.assetId, new Set());
          unverifiedReportIdsByAsset.set(row.assetId, new Set());
        }
        devicesByAsset.get(row.assetId)!.add(row.deviceHash);
        if (row.trust === "UNVERIFIED") {
          unverifiedReportIdsByAsset.get(row.assetId)!.add(row.reportId);
        }
      }

      const corroboratedAssetIds: string[] = [];
      const reportIdsToUpgrade = new Set<string>();

      for (const asset of assets) {
        const distinctDevices = devicesByAsset.get(asset.id)?.size ?? 0;
        if (distinctDevices >= corroborateConfig.thresholdDevices) {
          corroboratedAssetIds.push(asset.id);
          for (const rid of unverifiedReportIdsByAsset.get(asset.id) ?? []) {
            reportIdsToUpgrade.add(rid);
          }
        }
      }

      // Kiểm tra đồng thuận cho BULK
      const recentCategoryReports =
        await tx.findRecentAnonymousReportsForCategories({
          organizationId: orgId,
          locationId: location.id,
          categoryIds: bulkCategoryIds,
          since: windowSince,
        });

      const devicesByCat = new Map<string, Set<string>>();
      const unverifiedReportIdsByCat = new Map<string, Set<string>>();
      for (const row of recentCategoryReports) {
        if (!devicesByCat.has(row.categoryId)) {
          devicesByCat.set(row.categoryId, new Set());
          unverifiedReportIdsByCat.set(row.categoryId, new Set());
        }
        devicesByCat.get(row.categoryId)!.add(row.deviceHash);
        if (row.trust === "UNVERIFIED") {
          unverifiedReportIdsByCat.get(row.categoryId)!.add(row.reportId);
        }
      }

      const corroboratedBulkItems: Array<{ categoryId: string; quantity: number }> =
        [];
      for (const item of bulkItems) {
        const distinctDevices = devicesByCat.get(item.categoryId)?.size ?? 0;
        if (distinctDevices >= corroborateConfig.thresholdDevices) {
          corroboratedBulkItems.push(item);
          for (const rid of unverifiedReportIdsByCat.get(item.categoryId) ?? []) {
            reportIdsToUpgrade.add(rid);
          }
        }
      }

      if (reportIdsToUpgrade.size > 0) {
        await tx.upgradeReportsToCorroborated(Array.from(reportIdsToUpgrade));
        corroborated = true;
        if (reportIdsToUpgrade.has(createdReport.id)) {
          finalTrust = "CORROBORATED";
        }
      }

      if (corroboratedAssetIds.length > 0) {
        const activeCorroboratedAssets = assets.filter(
          (a) => corroboratedAssetIds.includes(a.id) && a.status === "ACTIVE"
        );
        const activeCorroboratedIds = activeCorroboratedAssets.map((a) => a.id);

        if (activeCorroboratedIds.length > 0) {
          affectedAssetCount = await tx.updateAssetsStatus({
            organizationId: orgId,
            assetIds: activeCorroboratedIds,
            fromStatus: "ACTIVE",
            toStatus: "FAULTY",
          });

          await tx.createAssetMovements(
            activeCorroboratedAssets.map((asset) => ({
              organizationId: orgId,
              assetId: asset.id,
              categoryId: asset.categoryId,
              fromLocationId: location.id,
              toLocationId: location.id,
              movementType: "FAULT_CORROBORATED",
              performedById: null,
              reason: `Báo hỏng ẩn danh đạt ngưỡng đồng thuận (${corroborateConfig.thresholdDevices} thiết bị)`,
            }))
          );
        }
      }

      for (const item of corroboratedBulkItems) {
        const stock = stockByCategory.get(item.categoryId);
        if (stock) {
          const safeDelta = Math.min(
            item.quantity,
            Math.max(0, stock.quantity - stock.brokenQuantity)
          );
          if (safeDelta > 0) {
            await tx.incrementStockBrokenQuantity({
              stockId: stock.id,
              delta: safeDelta,
            });
          }
        }
      }

      await tx.writeAuditLog({
        organizationId: orgId,
        actorId: null,
        action: corroborated
          ? "CORROBORATE_FAULT_REPORT"
          : "SUBMIT_ANONYMOUS_FAULT_REPORT",
        entityType: "FAULT_REPORT",
        entityId: createdReport.id,
        afterData: {
          locationId: location.id,
          trust: finalTrust,
          issueTypeCode: issueType.code,
          assetCount: uniqueAssetIds.length,
          corroboratedAssetCount: corroboratedAssetIds.length,
        },
      });
    }

    let thresholdAlert = false;
    let availableCount: number | null = null;
    if (
      location.minAvailableThreshold !== null &&
      affectedAssetCount > 0
    ) {
      availableCount = await tx.countActiveSerializedAssets(orgId, location.id);
      if (availableCount < location.minAvailableThreshold) {
        thresholdAlert = true;
        await tx.writeAuditLog({
          organizationId: orgId,
          actorId: context.user ? context.user.id : null,
          action: "ROOM_AVAILABILITY_BELOW_THRESHOLD",
          entityType: "LOCATION",
          entityId: location.id,
          afterData: {
            locationCode: location.code,
            availableCount,
            threshold: location.minAvailableThreshold,
          },
        });
      }
    }

    return {
      reportId: createdReport.id,
      trust: finalTrust,
      status: createdReport.status,
      deduplicated: false,
      corroborated,
      thresholdAlert,
      affectedAssetCount,
      availableCount,
    };
  });
}

export async function listIssueTypes(organizationId: string) {
  return prisma.issueType.findMany({
    where: { organizationId, isActive: true },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      appliesToCategoryId: true,
    },
  });
}

export interface FaultListFilters {
  locationId?: string;
  status?: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
  trust?: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
  fromDate?: string;
  toDate?: string;
  page?: number;
  pageSize?: number;
}

export async function listScopedFaultReports(
  user: AuthUserContext,
  filters: FaultListFilters = {}
) {
  const canRead = await can(user, "fault.read", filters.locationId ?? null);
  const canManageAny = await can(user, "fault.manage", filters.locationId ?? null);
  const locationFilter = await scopedLocationFilter(user);

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  const createdAtFilter: Prisma.DateTimeFilter = {};
  if (filters.fromDate) {
    createdAtFilter.gte = new Date(filters.fromDate);
  }
  if (filters.toDate) {
    const end = new Date(filters.toDate);
    end.setHours(23, 59, 59, 999);
    createdAtFilter.lte = end;
  }

  const where: Prisma.FaultReportWhereInput = {
    organizationId: user.organizationId,
    location: locationFilter,
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.trust ? { trust: filters.trust } : {}),
    ...(filters.fromDate || filters.toDate ? { createdAt: createdAtFilter } : {}),
  };

  if (!canRead && !canManageAny) {
    return {
      reports: [],
      total: 0,
      page,
      pageSize,
      groupSummaries: [],
      canManage: false,
    };
  }

  const [total, reports] = await Promise.all([
    prisma.faultReport.count({ where }),
    prisma.faultReport.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        location: { select: { id: true, code: true, name: true } },
        issueType: { select: { id: true, code: true, name: true } },
        reporter: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            asset: {
              select: {
                id: true,
                assetCode: true,
                name: true,
                status: true,
                groupMembers: {
                  include: {
                    group: { select: { id: true, code: true, name: true } },
                  },
                },
              },
            },
            category: { select: { id: true, code: true, name: true } },
          },
        },
        attachments: {
          select: { id: true, blobUrl: true, sizeBytes: true, contentType: true },
        },
      },
    }),
  ]);

  // Tổng hợp nhóm sự cố đang mở theo dãy/nhóm máy (VD: "Dãy 3: 12 máy")
  const openGroupMap = new Map<
    string,
    {
      groupId: string;
      groupName: string;
      locationId: string;
      locationCode: string;
      assetIds: Set<string>;
      reportIds: Set<string>;
    }
  >();

  for (const r of reports) {
    if (r.status === "FIXED" || r.status === "REJECTED") continue;
    for (const item of r.items) {
      if (!item.asset) continue;
      for (const gm of item.asset.groupMembers) {
        const key = `${r.locationId}:${gm.group.id}`;
        if (!openGroupMap.has(key)) {
          openGroupMap.set(key, {
            groupId: gm.group.id,
            groupName: gm.group.name,
            locationId: r.locationId,
            locationCode: r.location.code,
            assetIds: new Set(),
            reportIds: new Set(),
          });
        }
        const entry = openGroupMap.get(key)!;
        entry.assetIds.add(item.asset.id);
        entry.reportIds.add(r.id);
      }
    }
  }

  const groupSummaries = Array.from(openGroupMap.values())
    .filter((g) => g.assetIds.size > 1)
    .map((g) => ({
      groupId: g.groupId,
      groupName: g.groupName,
      locationId: g.locationId,
      locationCode: g.locationCode,
      assetCount: g.assetIds.size,
      reportIds: Array.from(g.reportIds),
    }));

  return {
    reports,
    total,
    page,
    pageSize,
    groupSummaries,
    canManage: canManageAny,
  };
}

export async function manageFaultReport(
  user: AuthUserContext,
  rawInput: UpdateFaultStatusInput
) {
  const input = updateFaultStatusSchema.parse(rawInput);
  return resolveFaultReportsInTx(user, {
    reportIds: [input.reportId],
    action: input.action,
    resolutionNote: input.resolutionNote,
  });
}

export async function resolveFaultGroup(
  user: AuthUserContext,
  rawInput: ResolveFaultGroupInput
) {
  const input = resolveFaultGroupSchema.parse(rawInput);
  return resolveFaultReportsInTx(user, {
    reportIds: input.reportIds,
    action: input.action,
    resolutionNote: input.resolutionNote,
  });
}

async function resolveFaultReportsInTx(
  user: AuthUserContext,
  params: {
    reportIds: string[];
    action: "ACKNOWLEDGE" | "REJECT" | "FIX" | "CORROBORATE";
    resolutionNote?: string;
  }
) {
  const uniqueReportIds = Array.from(new Set(params.reportIds));
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const reports = await tx.faultReport.findMany({
      where: {
        id: { in: uniqueReportIds },
        organizationId: user.organizationId,
      },
      include: {
        items: true,
      },
    });

    if (reports.length !== uniqueReportIds.length) {
      throw new MaintenanceServiceError(
        "Một hoặc nhiều báo cáo không tồn tại.",
        404,
        "REPORT_NOT_FOUND"
      );
    }

    const locationIds = Array.from(new Set(reports.map((r) => r.locationId)));
    for (const locId of locationIds) {
      const allowed = await can(user, "fault.manage", locId, scopeStore);
      if (!allowed) {
        throw new MaintenanceServiceError(
          "Bạn không có quyền xử lý báo cáo tại phòng này.",
          403,
          "FORBIDDEN"
        );
      }
    }

    const assetIdsToActivate = new Set<string>();
    const assetIdsToFault = new Set<string>();

    for (const report of reports) {
      let nextStatus = report.status;
      let nextTrust = report.trust;
      let closedAt = report.closedAt;

      if (params.action === "ACKNOWLEDGE") {
        if (report.status === "NEW") nextStatus = "ACKNOWLEDGED";
      } else if (params.action === "REJECT") {
        nextStatus = "REJECTED";
        nextTrust = "REJECTED";
        closedAt = now;
      } else if (params.action === "FIX") {
        nextStatus = "FIXED";
        closedAt = now;
        for (const item of report.items) {
          if (item.assetId) assetIdsToActivate.add(item.assetId);
        }
      } else if (params.action === "CORROBORATE") {
        if (report.trust === "UNVERIFIED") {
          nextTrust = "CORROBORATED";
          for (const item of report.items) {
            if (item.assetId) assetIdsToFault.add(item.assetId);
          }
        }
      }

      await tx.faultReport.update({
        where: { id: report.id },
        data: {
          status: nextStatus,
          trust: nextTrust,
          closedAt,
          ...(params.resolutionNote !== undefined
            ? { resolutionNote: params.resolutionNote }
            : {}),
        },
      });

      if (params.action === "FIX" && (report.trust === "VERIFIED" || report.trust === "CORROBORATED")) {
        for (const item of report.items) {
          if (!item.assetId) {
            const stock = await tx.assetStock.findUnique({
              where: {
                organizationId_locationId_categoryId: {
                  organizationId: user.organizationId,
                  locationId: report.locationId,
                  categoryId: item.categoryId,
                },
              },
            });
            if (stock && stock.brokenQuantity > 0) {
              await tx.assetStock.update({
                where: { id: stock.id },
                data: {
                  brokenQuantity: Math.max(0, stock.brokenQuantity - item.quantity),
                },
              });
            }
          }
        }
      }

      if (params.action === "CORROBORATE" && report.trust === "UNVERIFIED") {
        for (const item of report.items) {
          if (!item.assetId) {
            const stock = await tx.assetStock.findUnique({
              where: {
                organizationId_locationId_categoryId: {
                  organizationId: user.organizationId,
                  locationId: report.locationId,
                  categoryId: item.categoryId,
                },
              },
            });
            if (stock) {
              const safeDelta = Math.min(
                item.quantity,
                Math.max(0, stock.quantity - stock.brokenQuantity)
              );
              if (safeDelta > 0) {
                await tx.assetStock.update({
                  where: { id: stock.id },
                  data: { brokenQuantity: { increment: safeDelta } },
                });
              }
            }
          }
        }
      }
    }

    if (assetIdsToActivate.size > 0) {
      const ids = Array.from(assetIdsToActivate);
      await tx.asset.updateMany({
        where: {
          organizationId: user.organizationId,
          id: { in: ids },
          status: { in: ["FAULTY", "UNDER_REPAIR"] },
        },
        data: { status: "ACTIVE" },
      });

      const updatedAssets = await tx.asset.findMany({
        where: { organizationId: user.organizationId, id: { in: ids } },
        select: { id: true, categoryId: true, locationId: true },
      });
      await tx.assetMovement.createMany({
        data: updatedAssets.map((a) => ({
          organizationId: user.organizationId,
          assetId: a.id,
          categoryId: a.categoryId,
          fromLocationId: a.locationId,
          toLocationId: a.locationId,
          movementType: "FAULT_FIXED",
          performedById: user.id,
          reason: params.resolutionNote || "Đã sửa xong sự cố",
        })),
      });
    }

    if (assetIdsToFault.size > 0) {
      const ids = Array.from(assetIdsToFault);
      await tx.asset.updateMany({
        where: {
          organizationId: user.organizationId,
          id: { in: ids },
          status: "ACTIVE",
        },
        data: { status: "FAULTY" },
      });
    }

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: `FAULT_${params.action}`,
        entityType: "FAULT_REPORT",
        entityId: uniqueReportIds[0],
        afterData: {
          reportIds: uniqueReportIds,
          action: params.action,
          resolutionNote: params.resolutionNote ?? null,
        },
      },
      tx
    );

    return { updatedCount: uniqueReportIds.length };
  });
}

export async function getSeatLayoutForRoom(
  user: AuthUserContext,
  locationId: string
) {
  const [canReadLoc, canReport, canManageLoc, canManageFault] = await Promise.all([
    can(user, "location.read", locationId),
    can(user, "fault.report", locationId),
    can(user, "location.manage", locationId),
    can(user, "fault.manage", locationId),
  ]);

  if (!canReadLoc && !canReport) {
    throw new MaintenanceServiceError(
      "Bạn không có quyền xem sơ đồ phòng này.",
      403,
      "FORBIDDEN"
    );
  }

  const location = await prisma.location.findFirst({
    where: { id: locationId, organizationId: user.organizationId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      minAvailableThreshold: true,
      publicToken: true,
    },
  });

  if (!location) {
    throw new MaintenanceServiceError("Không tìm thấy phòng.", 404, "NOT_FOUND");
  }

  const [layout, assets, groups, pendingReports, issueTypes] = await Promise.all([
    prisma.seatLayout.findUnique({
      where: { locationId },
      include: {
        positions: {
          select: { id: true, assetId: true, rowIndex: true, colIndex: true },
        },
      },
    }),
    prisma.asset.findMany({
      where: { organizationId: user.organizationId, locationId },
      orderBy: { assetCode: "asc" },
      select: {
        id: true,
        assetCode: true,
        name: true,
        status: true,
        categoryId: true,
      },
    }),
    prisma.assetGroup.findMany({
      where: { organizationId: user.organizationId, locationId, isActive: true },
      orderBy: { code: "asc" },
      include: {
        members: { select: { assetId: true } },
      },
    }),
    prisma.faultReport.findMany({
      where: {
        organizationId: user.organizationId,
        locationId,
        status: { in: ["NEW", "ACKNOWLEDGED"] },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        issueType: { select: { id: true, name: true } },
        items: { select: { assetId: true } },
      },
    }),
    listIssueTypes(user.organizationId),
  ]);

  const unverifiedAssetIds = new Set<string>();
  for (const rep of pendingReports) {
    if (rep.trust === "UNVERIFIED") {
      for (const item of rep.items) {
        if (item.assetId) unverifiedAssetIds.add(item.assetId);
      }
    }
  }

  const totalAssets = assets.length;
  const availableAssets = assets.filter((a) => a.status === "ACTIVE").length;

  return {
    location,
    layout,
    assets,
    groups,
    pendingReports,
    issueTypes,
    unverifiedAssetIds: Array.from(unverifiedAssetIds),
    stats: {
      total: totalAssets,
      available: availableAssets,
    },
    permissions: {
      canReport,
      canEditLayout: canManageLoc,
      canManageFault,
    },
  };
}

export async function updateSeatLayout(
  user: AuthUserContext,
  rawInput: UpdateSeatLayoutInput
) {
  const input = updateSeatLayoutSchema.parse(rawInput);

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const allowed = await can(user, "location.manage", input.locationId, scopeStore);
    if (!allowed) {
      throw new MaintenanceServiceError(
        "Bạn không có quyền chỉnh sửa sơ đồ phòng này.",
        403,
        "FORBIDDEN"
      );
    }

    const location = await tx.location.findFirst({
      where: { id: input.locationId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!location) {
      throw new MaintenanceServiceError("Không tìm thấy phòng.", 404, "NOT_FOUND");
    }

    const assetIds = input.positions.map((p) => p.assetId);
    if (assetIds.length > 0) {
      const validAssets = await tx.asset.count({
        where: {
          organizationId: user.organizationId,
          locationId: input.locationId,
          id: { in: assetIds },
        },
      });
      if (validAssets !== assetIds.length) {
        throw new MaintenanceServiceError(
          "Có thiết bị không thuộc phòng này.",
          400,
          "INVALID_ASSETS"
        );
      }
    }

    const layout = await tx.seatLayout.upsert({
      where: { locationId: input.locationId },
      create: {
        organizationId: user.organizationId,
        locationId: input.locationId,
        rows: input.rows,
        cols: input.cols,
        orientation: input.orientation,
        rowLabels: (input.rowLabels ?? null) as Prisma.InputJsonValue,
        isEstimated: input.isEstimated,
      },
      update: {
        rows: input.rows,
        cols: input.cols,
        orientation: input.orientation,
        rowLabels: (input.rowLabels ?? null) as Prisma.InputJsonValue,
        isEstimated: input.isEstimated,
      },
    });

    await tx.seatPosition.deleteMany({
      where: { layoutId: layout.id, organizationId: user.organizationId },
    });

    if (input.positions.length > 0) {
      await tx.seatPosition.createMany({
        data: input.positions.map((p) => ({
          organizationId: user.organizationId,
          layoutId: layout.id,
          assetId: p.assetId,
          rowIndex: p.rowIndex,
          colIndex: p.colIndex,
        })),
      });
    }

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_SEAT_LAYOUT",
        entityType: "SEAT_LAYOUT",
        entityId: layout.id,
        afterData: {
          locationId: input.locationId,
          rows: input.rows,
          cols: input.cols,
          orientation: input.orientation,
          positionCount: input.positions.length,
        },
      },
      tx
    );

    return layout;
  });
}

export async function updateRoomThreshold(
  user: AuthUserContext,
  rawInput: UpdateRoomThresholdInput
) {
  const input = updateRoomThresholdSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const allowed = await can(user, "location.manage", input.locationId, scopeStore);
    if (!allowed) {
      throw new MaintenanceServiceError(
        "Bạn không có quyền cấu hình ngưỡng cảnh báo phòng này.",
        403,
        "FORBIDDEN"
      );
    }

    const existing = await tx.location.findFirst({
      where: { id: input.locationId, organizationId: user.organizationId },
      select: { id: true, minAvailableThreshold: true },
    });
    if (!existing) {
      throw new MaintenanceServiceError("Không tìm thấy phòng.", 404, "NOT_FOUND");
    }

    const updated = await tx.location.update({
      where: { id: existing.id },
      data: { minAvailableThreshold: input.minAvailableThreshold },
      select: { id: true, minAvailableThreshold: true },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ROOM_THRESHOLD",
        entityType: "LOCATION",
        entityId: existing.id,
        beforeData: { minAvailableThreshold: existing.minAvailableThreshold },
        afterData: { minAvailableThreshold: updated.minAvailableThreshold },
      },
      tx
    );

    return updated;
  });
}
