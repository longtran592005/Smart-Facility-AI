import type { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import {
  ASSET_STATUS,
  FAULT_STATUS,
  FAULT_TRUST,
  MOVEMENT_TYPE,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import {
  buildIpRateLimitKey,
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
import { notifyUsersInLocationScope } from "@/modules/notifications/service";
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
  minDistinctIps: number;
  windowHours: number;
}

export const DEFAULT_CORROBORATE_CONFIG: CorroborateConfig = {
  thresholdDevices: 3,
  minDistinctIps: 2,
  windowHours: 24,
};

export interface AnonymousFaultLimits {
  maxAssets: number;
  maxBulkItems: number;
}

export const DEFAULT_ANONYMOUS_FAULT_LIMITS: AnonymousFaultLimits = {
  maxAssets: 10,
  maxBulkItems: 5,
};

export interface FaultLocationRecord {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  path?: string;
  status: string;
  minAvailableThreshold: number | null;
  minAvailableCategoryId: string | null;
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
  ipHash: string | null;
  idempotencyKey: string | null;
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

export interface BlobUploadRecord {
  id: string;
  organizationId: string;
  blobUrl: string;
  pathname: string;
  sizeBytes: number;
  contentType: string;
  deviceHash: string;
  usedAt: Date | null;
}

export interface DuplicateCheckResult {
  existingReportId: string;
  existingTrust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
  existingStatus: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
  existingDescription: string;
  coveredAssetIds: string[];
  coveredBulkQuantities: Map<string, number>;
}

export interface FaultStoreTx {
  scopeStore: AuthScopeStore;
  acquireLocationFaultLock(locationId: string): Promise<void>;
  findLocationById(locationId: string): Promise<FaultLocationRecord | null>;
  findReportByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string
  ): Promise<FaultReportRecord | null>;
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
  findAvailableBlobUploads(params: {
    organizationId: string;
    deviceHash: string;
    uploadIds: string[];
  }): Promise<BlobUploadRecord[]>;
  markBlobUploadsUsed(uploadIds: string[], usedAt: Date): Promise<void>;
  getCorroborateConfig(organizationId: string): Promise<CorroborateConfig>;
  getAnonymousFaultLimits(organizationId: string): Promise<AnonymousFaultLimits>;
  findDuplicateAnonymousReport(params: {
    organizationId: string;
    locationId: string;
    deviceHash: string;
    issueTypeId: string;
    since: Date;
    assetIds: string[];
    bulkCategoryIds: string[];
  }): Promise<DuplicateCheckResult | null>;
  updateReportDescription(reportId: string, description: string): Promise<void>;
  createFaultReport(params: {
    organizationId: string;
    locationId: string;
    reporterUserId: string | null;
    deviceHash: string;
    ipHash: string | null;
    idempotencyKey: string | null;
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
  }): Promise<Array<{ id: string; categoryId: string }>>;
  updateStockBrokenQuantityObserved(params: {
    stockId: string;
    observedBrokenCount: number;
  }): Promise<number>;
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
      ipHash: string | null;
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
      ipHash: string | null;
      trust: string;
      categoryId: string;
      quantity: number;
    }>
  >;
  upgradeReportsToCorroborated(reportIds: string[]): Promise<void>;
  countActiveSerializedAssetsByCategory(
    organizationId: string,
    locationId: string,
    categoryId: string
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
  notifyScopedUsers?(params: {
    organizationId: string;
    locationPath: string;
    permissionCode: string;
    type: string;
    dedupeKey: string;
    payload: Record<string, unknown>;
    excludeUserId?: string | null;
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
  ipHash?: string | null;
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

/**
 * Tìm các đối tượng (máy định danh / nhóm số lượng) đã được cùng thiết bị báo trong cửa sổ 24h
 * để tránh trùng lặp hoàn toàn, nhưng vẫn giữ lại các máy mới khi chỉ trùng một phần (VD: báo 1-10 rồi báo 5-15).
 */
export async function findDuplicateAnonymousReport(
  prismaTx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    locationId: string;
    deviceHash: string;
    issueTypeId: string;
    since: Date;
    assetIds: string[];
    bulkCategoryIds: string[];
  }
): Promise<DuplicateCheckResult | null> {
  const candidates = await prismaTx.faultReport.findMany({
    where: {
      organizationId: params.organizationId,
      locationId: params.locationId,
      deviceHash: params.deviceHash,
      issueTypeId: params.issueTypeId,
      createdAt: { gte: params.since },
      status: { in: [FAULT_STATUS.NEW, FAULT_STATUS.ACKNOWLEDGED] },
      trust: { in: [FAULT_TRUST.UNVERIFIED, FAULT_TRUST.CORROBORATED] },
    },
    include: {
      items: {
        select: { assetId: true, categoryId: true, quantity: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  if (candidates.length === 0) return null;

  const coveredAssetSet = new Set<string>();
  const coveredBulkQuantities = new Map<string, number>();

  for (const rep of candidates) {
    for (const item of rep.items) {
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

  const latest = candidates[0];
  return {
    existingReportId: latest.id,
    existingTrust: latest.trust,
    existingStatus: latest.status,
    existingDescription: latest.description,
    coveredAssetIds: Array.from(coveredAssetSet),
    coveredBulkQuantities,
  };
}

/**
 * Cập nhật `broken_quantity = GREATEST(broken_quantity, observedBrokenCount)` nguyên tử có điều kiện.
 * Không cộng dồn qua nhiều báo cáo và không để lỗi CHECK rò rỉ ra ngoài.
 */
export async function incrementStockBrokenQuantity(
  prismaTx: Prisma.TransactionClient,
  params: { stockId: string; observedBrokenCount: number }
): Promise<number> {
  const affectedRows = await prismaTx.$executeRaw`
    UPDATE "asset_stocks"
    SET "broken_quantity" = GREATEST("broken_quantity", ${params.observedBrokenCount}),
        "updated_at" = NOW()
    WHERE "id" = ${params.stockId}
      AND "broken_quantity" < "quantity"
      AND ${params.observedBrokenCount} <= "quantity"
  `;
  return Number(affectedRows);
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
            async acquireLocationFaultLock(locationId) {
              await prismaTx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fault:${locationId}`}))`;
            },
            async findLocationById(locationId) {
              return prismaTx.location.findUnique({
                where: { id: locationId },
                select: {
                  id: true,
                  organizationId: true,
                  code: true,
                  name: true,
                  path: true,
                  status: true,
                  minAvailableThreshold: true,
                  minAvailableCategoryId: true,
                },
              });
            },
            async findReportByIdempotencyKey(organizationId, idempotencyKey) {
              return prismaTx.faultReport.findUnique({
                where: {
                  organizationId_idempotencyKey: {
                    organizationId,
                    idempotencyKey,
                  },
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
            async findAvailableBlobUploads({ organizationId, deviceHash, uploadIds }) {
              if (uploadIds.length === 0) return [];
              return prismaTx.blobUpload.findMany({
                where: {
                  organizationId,
                  deviceHash,
                  id: { in: uploadIds },
                  usedAt: null,
                },
                select: {
                  id: true,
                  organizationId: true,
                  blobUrl: true,
                  pathname: true,
                  sizeBytes: true,
                  contentType: true,
                  deviceHash: true,
                  usedAt: true,
                },
              });
            },
            async markBlobUploadsUsed(uploadIds, usedAt) {
              if (uploadIds.length === 0) return;
              await prismaTx.blobUpload.updateMany({
                where: { id: { in: uploadIds }, usedAt: null },
                data: { usedAt },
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
                minDistinctIps:
                  typeof val.minDistinctIps === "number" && val.minDistinctIps >= 1
                    ? val.minDistinctIps
                    : DEFAULT_CORROBORATE_CONFIG.minDistinctIps,
                windowHours:
                  typeof val.windowHours === "number" && val.windowHours >= 1
                    ? val.windowHours
                    : DEFAULT_CORROBORATE_CONFIG.windowHours,
              };
            },
            async getAnonymousFaultLimits(organizationId) {
              const row = await prismaTx.appSetting.findUnique({
                where: {
                  organizationId_key: {
                    organizationId,
                    key: "anonymous_fault_limits",
                  },
                },
              });
              const val = (row?.value ?? {}) as Partial<AnonymousFaultLimits>;
              return {
                maxAssets:
                  typeof val.maxAssets === "number" && val.maxAssets >= 1
                    ? val.maxAssets
                    : DEFAULT_ANONYMOUS_FAULT_LIMITS.maxAssets,
                maxBulkItems:
                  typeof val.maxBulkItems === "number" && val.maxBulkItems >= 1
                    ? val.maxBulkItems
                    : DEFAULT_ANONYMOUS_FAULT_LIMITS.maxBulkItems,
              };
            },
            async findDuplicateAnonymousReport(params) {
              return findDuplicateAnonymousReport(prismaTx, params);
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
                  ipHash: params.ipHash,
                  idempotencyKey: params.idempotencyKey,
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
              if (params.assetIds.length === 0) return [];
              const rows = await prismaTx.$queryRaw<
                Array<{ id: string; category_id: string }>
              >`
                UPDATE "assets"
                SET "status" = ${params.toStatus},
                    "updated_at" = NOW()
                WHERE "organization_id" = ${params.organizationId}
                  AND "id" = ANY(${params.assetIds}::text[])
                  AND "status" = ${params.fromStatus}
                RETURNING "id", "category_id"
              `;
              return rows.map((r) => ({ id: r.id, categoryId: r.category_id }));
            },
            async updateStockBrokenQuantityObserved(params) {
              return incrementStockBrokenQuantity(prismaTx, params);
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
                    trust: {
                      in: [FAULT_TRUST.UNVERIFIED, FAULT_TRUST.CORROBORATED],
                    },
                    status: { not: FAULT_STATUS.REJECTED },
                  },
                },
                select: {
                  assetId: true,
                  report: {
                    select: {
                      id: true,
                      deviceHash: true,
                      ipHash: true,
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
                  ipHash: i.report.ipHash,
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
                    trust: {
                      in: [FAULT_TRUST.UNVERIFIED, FAULT_TRUST.CORROBORATED],
                    },
                    status: { not: FAULT_STATUS.REJECTED },
                  },
                },
                select: {
                  categoryId: true,
                  quantity: true,
                  report: {
                    select: {
                      id: true,
                      deviceHash: true,
                      ipHash: true,
                      trust: true,
                    },
                  },
                },
              });

              return items.map((i) => ({
                reportId: i.report.id,
                deviceHash: i.report.deviceHash,
                ipHash: i.report.ipHash,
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
                  trust: FAULT_TRUST.UNVERIFIED,
                },
                data: { trust: FAULT_TRUST.CORROBORATED },
              });
            },
            async countActiveSerializedAssetsByCategory(
              organizationId,
              locationId,
              categoryId
            ) {
              return prismaTx.asset.count({
                where: {
                  organizationId,
                  locationId,
                  categoryId,
                  status: ASSET_STATUS.ACTIVE,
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
            async notifyScopedUsers(params) {
              await notifyUsersInLocationScope(prismaTx, params);
            },
          };

          return fn(tx);
        },
        { maxWait: 5000, timeout: 15000 }
      );
    },
  };
}

function resolveEffectiveIpHash(context: SubmitFaultReportContext): string | null {
  if (context.ipHash !== undefined) {
    return context.ipHash;
  }
  if (!context.headersList) {
    return null;
  }
  const ipKeyInfo = buildIpRateLimitKey(context.headersList);
  // Khi dùng khóa dự phòng (không có IP tin cậy) -> không tính vào ngưỡng minDistinctIps
  return ipKeyInfo.isFallback ? null : ipKeyInfo.key;
}

/**
 * Gửi báo cáo sự cố/hỏng hóc (hỗ trợ cả người đăng nhập lẫn báo hỏng ẩn danh qua QR).
 * - Đăng nhập có `fault.report` trong phạm vi: trust = VERIFIED, chuyển ACTIVE -> FAULTY ngay.
 * - Ẩn danh hoặc người đăng nhập ngoài phạm vi cùng tổ chức: trust = UNVERIFIED,
 *   lấy khóa tư vấn theo locationId, chống trùng một phần trong 24h,
 *   đồng thuận khi đạt >= N device_hash VÀ >= M ip_hash tin cậy trong cửa sổ thời gian.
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
  if (input.attachmentIds.length > maxAttachments) {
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
    const prev = mergedBulkMap.get(item.categoryId) ?? 0;
    if (item.quantity > prev) {
      mergedBulkMap.set(item.categoryId, item.quantity);
    }
  }
  const bulkItems = Array.from(mergedBulkMap.entries()).map(
    ([categoryId, quantity]) => ({ categoryId, quantity })
  );
  const bulkCategoryIds = bulkItems.map((b) => b.categoryId);

  const now = context.now ?? new Date();
  const effectiveIpHash = resolveEffectiveIpHash(context);

  // Kiểm tra rate limit trước khi vào transaction ghi dữ liệu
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

    // 0.7 Idempotency check
    if (input.idempotencyKey) {
      const existingByKey = await tx.findReportByIdempotencyKey(
        orgId,
        input.idempotencyKey
      );
      if (existingByKey) {
        return {
          reportId: existingByKey.id,
          trust: existingByKey.trust,
          status: existingByKey.status,
          deduplicated: true,
          corroborated: false,
          thresholdAlert: false,
          affectedAssetCount: 0,
          availableCount: null,
        };
      }
    }

    // 0.6 Người đăng nhập cùng tổ chức nhưng ngoài phạm vi fault.report -> xử lý như UNVERIFIED
    let isVerifiedReporter = false;
    if (context.user) {
      isVerifiedReporter = await can(
        context.user,
        "fault.report",
        location.id,
        tx.scopeStore
      );
    }

    // 0.5 Giới hạn số lượng cho nhánh ẩn danh / ngoài phạm vi
    if (!isVerifiedReporter) {
      const anonLimits = await tx.getAnonymousFaultLimits(orgId);
      if (
        uniqueAssetIds.length > anonLimits.maxAssets ||
        bulkItems.length > anonLimits.maxBulkItems
      ) {
        throw new MaintenanceServiceError(
          `Báo hỏng chưa xác thực chỉ cho phép tối đa ${anonLimits.maxAssets} thiết bị và ${anonLimits.maxBulkItems} nhóm số lượng mỗi lần.`,
          400,
          "ANONYMOUS_LIMIT_EXCEEDED"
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
          "Số lượng đang hỏng báo cáo vượt quá tổng số lượng hiện có trong phòng.",
          400,
          "BULK_EXCEEDS_QUANTITY"
        );
      }
    }

    // 0.8 Kiểm tra tệp đính kèm qua blob_uploads thuộc cùng tổ chức, deviceHash, chưa sử dụng
    const uniqueUploadIds = Array.from(new Set(input.attachmentIds));
    let validatedUploads: BlobUploadRecord[] = [];
    if (uniqueUploadIds.length > 0) {
      validatedUploads = await tx.findAvailableBlobUploads({
        organizationId: orgId,
        deviceHash: context.deviceHash,
        uploadIds: uniqueUploadIds,
      });
      if (validatedUploads.length !== uniqueUploadIds.length) {
        throw new MaintenanceServiceError(
          "Ảnh đính kèm không hợp lệ hoặc đã được sử dụng.",
          400,
          "INVALID_ATTACHMENT"
        );
      }
    }

    const corroborateConfig = await tx.getCorroborateConfig(orgId);
    const windowSince = new Date(
      now.getTime() - corroborateConfig.windowHours * 60 * 60 * 1000
    );

    let effectiveAssetIds = uniqueAssetIds;
    let effectiveBulkItems = bulkItems;

    // 0.2 Khóa tư vấn theo phòng TRƯỚC khi đọc báo cáo gần đây ở nhánh chưa xác thực
    if (!isVerifiedReporter) {
      await tx.acquireLocationFaultLock(location.id);

      const dupResult = await tx.findDuplicateAnonymousReport({
        organizationId: orgId,
        locationId: location.id,
        deviceHash: context.deviceHash,
        issueTypeId: issueType.id,
        since: windowSince,
        assetIds: uniqueAssetIds,
        bulkCategoryIds,
      });

      if (dupResult) {
        const coveredAssets = new Set(dupResult.coveredAssetIds);
        effectiveAssetIds = uniqueAssetIds.filter((id) => !coveredAssets.has(id));
        effectiveBulkItems = bulkItems.filter((item) => {
          const prevQty = dupResult.coveredBulkQuantities.get(item.categoryId) ?? 0;
          return item.quantity > prevQty;
        });

        if (effectiveAssetIds.length === 0 && effectiveBulkItems.length === 0) {
          if (
            input.description &&
            input.description !== dupResult.existingDescription
          ) {
            const mergedDesc = [dupResult.existingDescription, input.description]
              .filter(Boolean)
              .join(" | ")
              .slice(0, 500);
            await tx.updateReportDescription(dupResult.existingReportId, mergedDesc);
          }
          return {
            reportId: dupResult.existingReportId,
            trust: dupResult.existingTrust,
            status: dupResult.existingStatus,
            deduplicated: true,
            corroborated: false,
            thresholdAlert: false,
            affectedAssetCount: 0,
            availableCount: null,
          };
        }
      }
    }

    const effectiveAssets = assets.filter((a) =>
      effectiveAssetIds.includes(a.id)
    );
    const effectiveBulkCategoryIds = effectiveBulkItems.map((b) => b.categoryId);

    const initialTrust = isVerifiedReporter
      ? FAULT_TRUST.VERIFIED
      : FAULT_TRUST.UNVERIFIED;

    const itemsToCreate: Array<{
      assetId: string | null;
      categoryId: string;
      quantity: number;
    }> = [
      ...effectiveAssets.map((a) => ({
        assetId: a.id,
        categoryId: a.categoryId,
        quantity: 1,
      })),
      ...effectiveBulkItems.map((b) => ({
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
      ipHash: effectiveIpHash,
      idempotencyKey: input.idempotencyKey ?? null,
      issueTypeId: issueType.id,
      description: input.description,
      trust: initialTrust,
      status: FAULT_STATUS.NEW,
      source: input.source,
      items: itemsToCreate,
      attachments: validatedUploads.map((u) => ({
        blobUrl: u.blobUrl,
        sizeBytes: u.sizeBytes,
        contentType: u.contentType,
      })),
    });

    if (validatedUploads.length > 0) {
      await tx.markBlobUploadsUsed(
        validatedUploads.map((u) => u.id),
        now
      );
    }

    let finalTrust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED" =
      initialTrust;
    let corroborated = false;
    let affectedAssetCount = 0;

    if (initialTrust === FAULT_TRUST.VERIFIED) {
      // Nhánh xác thực: cập nhật ACTIVE -> FAULTY bằng UPDATE ... RETURNING và ghi movements theo đúng id trả về
      const activeAssetIds = effectiveAssets
        .filter((a) => a.status === ASSET_STATUS.ACTIVE)
        .map((a) => a.id);

      if (activeAssetIds.length > 0) {
        const updatedAssets = await tx.updateAssetsStatus({
          organizationId: orgId,
          assetIds: activeAssetIds,
          fromStatus: ASSET_STATUS.ACTIVE,
          toStatus: ASSET_STATUS.FAULTY,
        });
        affectedAssetCount = updatedAssets.length;

        if (updatedAssets.length > 0) {
          await tx.createAssetMovements(
            updatedAssets.map((asset) => ({
              organizationId: orgId,
              assetId: asset.id,
              categoryId: asset.categoryId,
              fromLocationId: location.id,
              toLocationId: location.id,
              movementType: MOVEMENT_TYPE.FAULT_REPORTED,
              performedById: context.user ? context.user.id : null,
              reason: `Báo hỏng xác thực (${issueType.name})`,
            }))
          );
        }
      }

      for (const item of effectiveBulkItems) {
        const stock = stockByCategory.get(item.categoryId);
        if (stock && item.quantity > stock.brokenQuantity) {
          const updatedCount = await tx.updateStockBrokenQuantityObserved({
            stockId: stock.id,
            observedBrokenCount: item.quantity,
          });
          if (updatedCount === 0 && stock.brokenQuantity >= stock.quantity) {
            throw new MaintenanceServiceError(
              "Tổng số lượng hỏng đã đạt tối đa số lượng hiện có trong phòng.",
              400,
              "BULK_EXCEEDS_QUANTITY"
            );
          }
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
          trust: FAULT_TRUST.VERIFIED,
          issueTypeCode: issueType.code,
          assetCount: effectiveAssetIds.length,
          bulkItemCount: effectiveBulkItems.length,
        },
      });
    } else {
      // Nhánh ẩn danh / ngoài phạm vi: đồng thuận khi >= N thiết bị VÀ >= M IP tin cậy khác nhau
      const recentAssetReports = await tx.findRecentAnonymousReportsForAssets({
        organizationId: orgId,
        locationId: location.id,
        assetIds: effectiveAssetIds,
        since: windowSince,
      });

      const devicesByAsset = new Map<string, Set<string>>();
      const ipsByAsset = new Map<string, Set<string>>();
      const unverifiedReportIdsByAsset = new Map<string, Set<string>>();

      for (const row of recentAssetReports) {
        if (!devicesByAsset.has(row.assetId)) {
          devicesByAsset.set(row.assetId, new Set());
          ipsByAsset.set(row.assetId, new Set());
          unverifiedReportIdsByAsset.set(row.assetId, new Set());
        }
        devicesByAsset.get(row.assetId)!.add(row.deviceHash);
        if (row.ipHash) {
          ipsByAsset.get(row.assetId)!.add(row.ipHash);
        }
        if (row.trust === FAULT_TRUST.UNVERIFIED) {
          unverifiedReportIdsByAsset.get(row.assetId)!.add(row.reportId);
        }
      }

      const corroboratedAssetIds: string[] = [];
      const reportIdsToUpgrade = new Set<string>();

      for (const asset of effectiveAssets) {
        const distinctDevices = devicesByAsset.get(asset.id)?.size ?? 0;
        const distinctIps = ipsByAsset.get(asset.id)?.size ?? 0;
        if (
          distinctDevices >= corroborateConfig.thresholdDevices &&
          distinctIps >= corroborateConfig.minDistinctIps
        ) {
          corroboratedAssetIds.push(asset.id);
          for (const rid of unverifiedReportIdsByAsset.get(asset.id) ?? []) {
            reportIdsToUpgrade.add(rid);
          }
        }
      }

      const recentCategoryReports =
        await tx.findRecentAnonymousReportsForCategories({
          organizationId: orgId,
          locationId: location.id,
          categoryIds: effectiveBulkCategoryIds,
          since: windowSince,
        });

      const devicesByCat = new Map<string, Set<string>>();
      const ipsByCat = new Map<string, Set<string>>();
      const maxObservedByCat = new Map<string, number>();
      const unverifiedReportIdsByCat = new Map<string, Set<string>>();

      for (const row of recentCategoryReports) {
        if (!devicesByCat.has(row.categoryId)) {
          devicesByCat.set(row.categoryId, new Set());
          ipsByCat.set(row.categoryId, new Set());
          maxObservedByCat.set(row.categoryId, 0);
          unverifiedReportIdsByCat.set(row.categoryId, new Set());
        }
        devicesByCat.get(row.categoryId)!.add(row.deviceHash);
        if (row.ipHash) {
          ipsByCat.get(row.categoryId)!.add(row.ipHash);
        }
        const curMax = maxObservedByCat.get(row.categoryId) ?? 0;
        if (row.quantity > curMax) {
          maxObservedByCat.set(row.categoryId, row.quantity);
        }
        if (row.trust === FAULT_TRUST.UNVERIFIED) {
          unverifiedReportIdsByCat.get(row.categoryId)!.add(row.reportId);
        }
      }

      const corroboratedBulkItems: Array<{ categoryId: string; quantity: number }> =
        [];
      for (const item of effectiveBulkItems) {
        const distinctDevices = devicesByCat.get(item.categoryId)?.size ?? 0;
        const distinctIps = ipsByCat.get(item.categoryId)?.size ?? 0;
        if (
          distinctDevices >= corroborateConfig.thresholdDevices &&
          distinctIps >= corroborateConfig.minDistinctIps
        ) {
          corroboratedBulkItems.push({
            categoryId: item.categoryId,
            quantity: maxObservedByCat.get(item.categoryId) ?? item.quantity,
          });
          for (const rid of unverifiedReportIdsByCat.get(item.categoryId) ?? []) {
            reportIdsToUpgrade.add(rid);
          }
        }
      }

      if (reportIdsToUpgrade.size > 0) {
        await tx.upgradeReportsToCorroborated(Array.from(reportIdsToUpgrade));
        corroborated = true;
        if (reportIdsToUpgrade.has(createdReport.id)) {
          finalTrust = FAULT_TRUST.CORROBORATED;
        }
      }

      if (corroboratedAssetIds.length > 0) {
        const activeCorroboratedIds = effectiveAssets
          .filter(
            (a) =>
              corroboratedAssetIds.includes(a.id) &&
              a.status === ASSET_STATUS.ACTIVE
          )
          .map((a) => a.id);

        if (activeCorroboratedIds.length > 0) {
          const updatedAssets = await tx.updateAssetsStatus({
            organizationId: orgId,
            assetIds: activeCorroboratedIds,
            fromStatus: ASSET_STATUS.ACTIVE,
            toStatus: ASSET_STATUS.FAULTY,
          });
          affectedAssetCount = updatedAssets.length;

          if (updatedAssets.length > 0) {
            await tx.createAssetMovements(
              updatedAssets.map((asset) => ({
                organizationId: orgId,
                assetId: asset.id,
                categoryId: asset.categoryId,
                fromLocationId: location.id,
                toLocationId: location.id,
                movementType: MOVEMENT_TYPE.FAULT_CORROBORATED,
                performedById: null,
                reason: `Báo hỏng ẩn danh đạt ngưỡng đồng thuận (${corroborateConfig.thresholdDevices} thiết bị, ${corroborateConfig.minDistinctIps} IP)`,
              }))
            );
          }
        }
      }

      for (const item of corroboratedBulkItems) {
        const stock = stockByCategory.get(item.categoryId);
        if (stock) {
          const safeObserved = Math.min(item.quantity, stock.quantity);
          if (safeObserved > stock.brokenQuantity) {
            await tx.updateStockBrokenQuantityObserved({
              stockId: stock.id,
              observedBrokenCount: safeObserved,
            });
          }
        }
      }

      await tx.writeAuditLog({
        organizationId: orgId,
        actorId: context.user ? context.user.id : null,
        action: corroborated
          ? "CORROBORATE_FAULT_REPORT"
          : "SUBMIT_ANONYMOUS_FAULT_REPORT",
        entityType: "FAULT_REPORT",
        entityId: createdReport.id,
        afterData: {
          locationId: location.id,
          trust: finalTrust,
          issueTypeCode: issueType.code,
          assetCount: effectiveAssetIds.length,
          corroboratedAssetCount: corroboratedAssetIds.length,
        },
      });
      if (tx.notifyScopedUsers && location.path) {
        await tx.notifyScopedUsers({
          organizationId: orgId,
          locationPath: location.path,
          permissionCode: "fault.manage",
          type: corroborated ? "FAULT_CORROBORATED" : "FAULT_NEW",
          dedupeKey: corroborated
            ? `fault-corroborated:${location.id}`
            : `fault-new:${location.id}`,
          payload: {
            locationId: location.id,
            locationCode: location.code,
            reportId: createdReport.id,
            assetCount: effectiveAssetIds.length,
          },
          excludeUserId: context.user?.id ?? null,
        });
      }
    }

    if (initialTrust === FAULT_TRUST.VERIFIED && tx.notifyScopedUsers && location.path) {
      await tx.notifyScopedUsers({
        organizationId: orgId,
        locationPath: location.path,
        permissionCode: "fault.manage",
        type: "FAULT_NEW",
        dedupeKey: `fault-new:${location.id}`,
        payload: {
          locationId: location.id,
          locationCode: location.code,
          reportId: createdReport.id,
          assetCount: effectiveAssetIds.length,
        },
        excludeUserId: context.user?.id ?? null,
      });
    }

    let thresholdAlert = false;
    let availableCount: number | null = null;
    if (
      location.minAvailableThreshold !== null &&
      location.minAvailableCategoryId !== null &&
      affectedAssetCount > 0
    ) {
      availableCount = await tx.countActiveSerializedAssetsByCategory(
        orgId,
        location.id,
        location.minAvailableCategoryId
      );
      if (availableCount < location.minAvailableThreshold) {
        thresholdAlert = true;
        if (tx.notifyScopedUsers && location.path) {
          await tx.notifyScopedUsers({
            organizationId: orgId,
            locationPath: location.path,
            permissionCode: "fault.manage",
            type: "ROOM_THRESHOLD",
            dedupeKey: `room-threshold:${location.id}`,
            payload: {
              locationId: location.id,
              locationCode: location.code,
              categoryId: location.minAvailableCategoryId,
              availableCount,
              threshold: location.minAvailableThreshold,
            },
          });
        }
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
    if (r.status === FAULT_STATUS.FIXED || r.status === FAULT_STATUS.REJECTED) {
      continue;
    }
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
        if (report.status === FAULT_STATUS.NEW) {
          nextStatus = FAULT_STATUS.ACKNOWLEDGED;
        }
      } else if (params.action === "REJECT") {
        nextStatus = FAULT_STATUS.REJECTED;
        nextTrust = FAULT_TRUST.REJECTED;
        closedAt = now;
      } else if (params.action === "FIX") {
        nextStatus = FAULT_STATUS.FIXED;
        closedAt = now;
        for (const item of report.items) {
          if (item.assetId) assetIdsToActivate.add(item.assetId);
        }
      } else if (params.action === "CORROBORATE") {
        if (report.trust === FAULT_TRUST.UNVERIFIED) {
          nextTrust = FAULT_TRUST.CORROBORATED;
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

      if (
        params.action === "FIX" &&
        (report.trust === FAULT_TRUST.VERIFIED ||
          report.trust === FAULT_TRUST.CORROBORATED)
      ) {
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

      if (
        params.action === "CORROBORATE" &&
        report.trust === FAULT_TRUST.UNVERIFIED
      ) {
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
              const observed = Math.min(item.quantity, stock.quantity);
              if (observed > stock.brokenQuantity) {
                await incrementStockBrokenQuantity(tx, {
                  stockId: stock.id,
                  observedBrokenCount: observed,
                });
              }
            }
          }
        }
      }
    }

    if (assetIdsToActivate.size > 0) {
      const ids = Array.from(assetIdsToActivate);
      const updatedAssets = await tx.$queryRaw<
        Array<{ id: string; category_id: string; location_id: string }>
      >`
        UPDATE "assets"
        SET "status" = ${ASSET_STATUS.ACTIVE},
            "updated_at" = NOW()
        WHERE "organization_id" = ${user.organizationId}
          AND "id" = ANY(${ids}::text[])
          AND "status" IN (${ASSET_STATUS.FAULTY}, ${ASSET_STATUS.UNDER_REPAIR})
        RETURNING "id", "category_id", "location_id"
      `;

      if (updatedAssets.length > 0) {
        await tx.assetMovement.createMany({
          data: updatedAssets.map((a) => ({
            organizationId: user.organizationId,
            assetId: a.id,
            categoryId: a.category_id,
            fromLocationId: a.location_id,
            toLocationId: a.location_id,
            movementType: MOVEMENT_TYPE.FAULT_FIXED,
            performedById: user.id,
            reason: params.resolutionNote || "Đã sửa xong sự cố",
          })),
        });
      }
    }

    if (assetIdsToFault.size > 0) {
      const ids = Array.from(assetIdsToFault);
      await tx.$queryRaw`
        UPDATE "assets"
        SET "status" = ${ASSET_STATUS.FAULTY},
            "updated_at" = NOW()
        WHERE "organization_id" = ${user.organizationId}
          AND "id" = ANY(${ids}::text[])
          AND "status" = ${ASSET_STATUS.ACTIVE}
      `;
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
      minAvailableCategoryId: true,
      publicToken: true,
    },
  });

  if (!location) {
    throw new MaintenanceServiceError("Không tìm thấy phòng.", 404, "NOT_FOUND");
  }

  const [layout, assets, groups, pendingReports, issueTypes, categories] =
    await Promise.all([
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
          status: { in: [FAULT_STATUS.NEW, FAULT_STATUS.ACKNOWLEDGED] },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
        include: {
          issueType: { select: { id: true, name: true } },
          items: { select: { assetId: true } },
        },
      }),
      listIssueTypes(user.organizationId),
      prisma.assetCategory.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          trackingMode: "SERIALIZED",
        },
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true },
      }),
    ]);

  const unverifiedAssetIds = new Set<string>();
  for (const rep of pendingReports) {
    if (rep.trust === FAULT_TRUST.UNVERIFIED) {
      for (const item of rep.items) {
        if (item.assetId) unverifiedAssetIds.add(item.assetId);
      }
    }
  }

  const totalAssets = assets.length;
  const availableAssets = assets.filter(
    (a) => a.status === ASSET_STATUS.ACTIVE
  ).length;

  return {
    location,
    layout,
    assets,
    groups,
    pendingReports,
    issueTypes,
    categories,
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
      select: {
        id: true,
        minAvailableThreshold: true,
        minAvailableCategoryId: true,
      },
    });
    if (!existing) {
      throw new MaintenanceServiceError("Không tìm thấy phòng.", 404, "NOT_FOUND");
    }

    if (input.minAvailableCategoryId) {
      const cat = await tx.assetCategory.findFirst({
        where: {
          id: input.minAvailableCategoryId,
          organizationId: user.organizationId,
          isActive: true,
        },
        select: { id: true },
      });
      if (!cat) {
        throw new MaintenanceServiceError(
          "Loại tài sản áp dụng ngưỡng không hợp lệ.",
          400,
          "INVALID_CATEGORY"
        );
      }
    }

    const updated = await tx.location.update({
      where: { id: existing.id },
      data: {
        minAvailableThreshold: input.minAvailableThreshold,
        minAvailableCategoryId:
          input.minAvailableThreshold === null
            ? null
            : input.minAvailableCategoryId,
      },
      select: {
        id: true,
        minAvailableThreshold: true,
        minAvailableCategoryId: true,
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "UPDATE_ROOM_THRESHOLD",
        entityType: "LOCATION",
        entityId: existing.id,
        beforeData: {
          minAvailableThreshold: existing.minAvailableThreshold,
          minAvailableCategoryId: existing.minAvailableCategoryId,
        },
        afterData: {
          minAvailableThreshold: updated.minAvailableThreshold,
          minAvailableCategoryId: updated.minAvailableCategoryId,
        },
      },
      tx
    );

    return updated;
  });
}
