import type { Prisma } from "@prisma/client";
import { ENTITY_TYPE } from "@/lib/constants";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedAssetFilter,
  type AuthUserContext,
} from "@/modules/auth/service";
import { generatePublicToken } from "@/modules/qr/service";
import { MAX_BATCH_ASSETS, type BatchCreateAssetsInput } from "./schema";

export interface GeneratedAssetCandidate {
  assetCode: string;
  name: string;
  exists: boolean;
}

export interface BatchAssetsPreview {
  totalRequested: number;
  toCreateCount: number;
  duplicateCodes: string[];
  items: GeneratedAssetCandidate[];
}

export interface BatchAssetsResult {
  createdCount: number;
  skippedCodes: string[];
}

export interface BatchAssetsTx {
  acquireOrgLock(organizationId: string): Promise<void>;
  checkCanManageAsset(user: AuthUserContext, locationId: string): Promise<boolean>;
  findLocation(organizationId: string, locationId: string): Promise<{ id: string } | null>;
  findCategory(
    organizationId: string,
    categoryId: string
  ): Promise<{ id: string; trackingMode: "SERIALIZED" | "BULK" } | null>;
  hasActiveAssetStatus(organizationId: string, statusCode: string): Promise<boolean>;
  findExistingAssetCodes(organizationId: string, assetCodes: string[]): Promise<string[]>;
  insertAssetsInBatches(
    rows: Array<{
      organizationId: string;
      categoryId: string;
      locationId: string;
      assetCode: string;
      name: string;
      status: string;
      attributes: Prisma.InputJsonValue;
      notes: string | null;
      publicToken: string;
    }>
  ): Promise<void>;
  createBatchMovement(data: {
    organizationId: string;
    categoryId: string;
    toLocationId: string;
    quantity: number;
    performedById: string;
    reason: string;
  }): Promise<void>;
  writeAudit(data: {
    organizationId: string;
    actorId: string;
    entityId: string;
    afterData: unknown;
  }): Promise<void>;
}

export interface BatchAssetsStore {
  runInTransaction<T>(fn: (tx: BatchAssetsTx) => Promise<T>): Promise<T>;
}

const prismaBatchAssetsStore: BatchAssetsStore = {
  runInTransaction(fn) {
    return prisma.$transaction(
      async (tx) => {
        const txScopeStore = createPrismaScopeStore(tx);
        const adapter: BatchAssetsTx = {
          async acquireOrgLock(organizationId) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`batch-assets:${organizationId}`}))`;
          },
          async checkCanManageAsset(user, locationId) {
            return can(user, "asset.manage", locationId, txScopeStore);
          },
          async findLocation(organizationId, locationId) {
            return tx.location.findFirst({
              where: { id: locationId, organizationId },
              select: { id: true },
            });
          },
          async findCategory(organizationId, categoryId) {
            return tx.assetCategory.findFirst({
              where: { id: categoryId, organizationId, isActive: true },
              select: { id: true, trackingMode: true },
            });
          },
          async hasActiveAssetStatus(organizationId, statusCode) {
            const st = await tx.systemStatus.findFirst({
              where: {
                organizationId,
                entityType: ENTITY_TYPE.ASSET,
                code: statusCode,
                isActive: true,
              },
              select: { id: true },
            });
            return Boolean(st);
          },
          async findExistingAssetCodes(organizationId, assetCodes) {
            const rows = await tx.asset.findMany({
              where: { organizationId, assetCode: { in: assetCodes } },
              select: { assetCode: true },
            });
            return rows.map((r) => r.assetCode);
          },
          async insertAssetsInBatches(rows) {
            // Chia lô 100 bản ghi để tránh quá tải câu lệnh SQL khi sinh tới 500 mã
            for (let i = 0; i < rows.length; i += 100) {
              await tx.asset.createMany({ data: rows.slice(i, i + 100) });
            }
          },
          async createBatchMovement(data) {
            await tx.assetMovement.create({
              data: {
                organizationId: data.organizationId,
                assetId: null,
                categoryId: data.categoryId,
                fromLocationId: null,
                toLocationId: data.toLocationId,
                quantity: data.quantity,
                movementType: "CREATED",
                reason: data.reason,
                performedById: data.performedById,
              },
            });
          },
          async writeAudit(data) {
            await recordAuditLog(
              {
                organizationId: data.organizationId,
                actorId: data.actorId,
                action: "BATCH_CREATE_ASSETS",
                entityType: ENTITY_TYPE.ASSET,
                entityId: data.entityId,
                afterData: data.afterData,
              },
              tx
            );
          },
        };
        return fn(adapter);
      },
      { maxWait: 15000, timeout: 45000 }
    );
  },
};

export function buildAssetCandidates(
  codePrefix: string,
  namePrefix: string,
  startNumber: number,
  endNumber: number,
  numberPadding: number
): Array<{ assetCode: string; name: string }> {
  const total = endNumber - startNumber + 1;
  if (total <= 0 || total > MAX_BATCH_ASSETS) {
    throw new Error(`Số lượng mã mỗi lần sinh phải từ 1 đến ${MAX_BATCH_ASSETS}.`);
  }

  const list: Array<{ assetCode: string; name: string }> = [];
  for (let n = startNumber; n <= endNumber; n++) {
    const suffix = numberPadding > 1 ? String(n).padStart(numberPadding, "0") : String(n);
    list.push({
      assetCode: `${codePrefix}${suffix}`,
      name: `${namePrefix} ${suffix}`,
    });
  }
  return list;
}

export async function previewBatchAssets(
  user: AuthUserContext,
  input: BatchCreateAssetsInput
): Promise<BatchAssetsPreview> {
  const allowed = await can(user, "asset.manage", input.locationId);
  if (!allowed) {
    throw new Error("Bạn không có quyền sinh tài sản tại vị trí này.");
  }

  const candidates = buildAssetCandidates(
    input.codePrefix,
    input.namePrefix,
    input.startNumber,
    input.endNumber,
    input.numberPadding
  );

  const existing = await prisma.asset.findMany({
    where: {
      organizationId: user.organizationId,
      assetCode: { in: candidates.map((c) => c.assetCode) },
    },
    select: { assetCode: true },
  });
  const dupSet = new Set(existing.map((e) => e.assetCode));

  return {
    totalRequested: candidates.length,
    toCreateCount: candidates.length - dupSet.size,
    duplicateCodes: candidates.filter((c) => dupSet.has(c.assetCode)).map((c) => c.assetCode),
    items: candidates.map((c) => ({
      assetCode: c.assetCode,
      name: c.name,
      exists: dupSet.has(c.assetCode),
    })),
  };
}

/**
 * Sinh dải tài sản định danh (tối đa 500 mã) trong MỘT transaction:
 * - Khóa tư vấn theo tổ chức + kiểm tra can(user, "asset.manage", locationId) bên trong transaction.
 * - Kiểm tra trùng asset_code toàn tổ chức: mặc định từ chối cả lô; nếu skipExisting = true thì bỏ qua mã đã có.
 * - Chèn chia lô 100 dòng/lần và ghi 1 bản ghi asset_movements ("CREATED") tổng hợp theo lô.
 */
export async function batchCreateAssets(
  user: AuthUserContext,
  input: BatchCreateAssetsInput,
  store: BatchAssetsStore = prismaBatchAssetsStore
): Promise<BatchAssetsResult> {
  const candidates = buildAssetCandidates(
    input.codePrefix,
    input.namePrefix,
    input.startNumber,
    input.endNumber,
    input.numberPadding
  );

  return store.runInTransaction(async (tx) => {
    await tx.acquireOrgLock(user.organizationId);

    const allowed = await tx.checkCanManageAsset(user, input.locationId);
    if (!allowed) {
      throw new Error("Bạn không có quyền sinh tài sản tại vị trí này.");
    }

    const [location, category, validStatus] = await Promise.all([
      tx.findLocation(user.organizationId, input.locationId),
      tx.findCategory(user.organizationId, input.categoryId),
      tx.hasActiveAssetStatus(user.organizationId, input.status),
    ]);

    if (!location) {
      throw new Error("Vị trí được chọn không tồn tại trong tổ chức.");
    }
    if (!category || category.trackingMode !== "SERIALIZED") {
      throw new Error("Loại tài sản không hợp lệ hoặc không thuộc chế độ định danh (SERIALIZED).");
    }
    if (!validStatus) {
      throw new Error(`Trạng thái "${input.status}" không tồn tại hoặc đã ngừng dùng.`);
    }

    const existingCodes = await tx.findExistingAssetCodes(
      user.organizationId,
      candidates.map((c) => c.assetCode)
    );
    const dupSet = new Set(existingCodes);

    if (dupSet.size > 0 && !input.skipExisting) {
      throw new Error(
        `Có ${dupSet.size} mã tài sản bị trùng: ${existingCodes.slice(0, 15).join(", ")}${existingCodes.length > 15 ? "..." : ""}. Đã hủy toàn bộ lô.`
      );
    }

    const toCreate = candidates.filter((c) => !dupSet.has(c.assetCode));
    if (toCreate.length === 0) {
      return { createdCount: 0, skippedCodes: existingCodes };
    }

    await tx.insertAssetsInBatches(
      toCreate.map((item) => ({
        organizationId: user.organizationId,
        categoryId: category.id,
        locationId: location.id,
        assetCode: item.assetCode,
        name: item.name,
        status: input.status,
        attributes: input.attributesJson as Prisma.InputJsonValue,
        notes: input.notes ?? null,
        publicToken: generatePublicToken(16),
      }))
    );

    await tx.createBatchMovement({
      organizationId: user.organizationId,
      categoryId: category.id,
      toLocationId: location.id,
      quantity: toCreate.length,
      performedById: user.id,
      reason: `Sinh dải tài sản ${toCreate[0].assetCode}..${toCreate[toCreate.length - 1].assetCode}`,
    });

    await tx.writeAudit({
      organizationId: user.organizationId,
      actorId: user.id,
      entityId: location.id,
      afterData: {
        categoryId: category.id,
        createdCount: toCreate.length,
        skippedCount: existingCodes.length,
        firstCode: toCreate[0].assetCode,
        lastCode: toCreate[toCreate.length - 1].assetCode,
      },
    });

    return {
      createdCount: toCreate.length,
      skippedCodes: existingCodes,
    };
  });
}

export async function listScopedAssets(
  user: AuthUserContext,
  params: {
    selectedScopePath?: string | null;
    locationId?: string;
    categoryId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }
) {
  const scopeFilter = await scopedAssetFilter(user);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, params.pageSize ?? 25));

  const andClauses: Prisma.AssetWhereInput[] = [scopeFilter];
  if (params.selectedScopePath) {
    andClauses.push({ location: { path: { startsWith: params.selectedScopePath } } });
  }
  if (params.locationId) {
    andClauses.push({ locationId: params.locationId });
  }
  if (params.categoryId) {
    andClauses.push({ categoryId: params.categoryId });
  }
  if (params.status) {
    andClauses.push({ status: params.status });
  }
  if (params.search?.trim()) {
    const q = params.search.trim();
    andClauses.push({
      OR: [
        { assetCode: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  const where: Prisma.AssetWhereInput = { AND: andClauses };

  const [total, items] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      include: {
        category: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ assetCode: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
