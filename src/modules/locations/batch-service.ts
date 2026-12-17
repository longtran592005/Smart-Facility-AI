import { randomUUID } from "node:crypto";
import { ENTITY_TYPE } from "@/lib/constants";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  type AuthUserContext,
} from "@/modules/auth/service";
import { MAX_BATCH_ROOMS, type BatchCreateRoomsInput } from "./schema";
import { buildLocationPath } from "./service";

export interface GeneratedRoomCandidate {
  code: string;
  name: string;
  exists: boolean;
}

export interface BatchRoomsPreview {
  totalRequested: number;
  toCreateCount: number;
  duplicateCodes: string[];
  items: GeneratedRoomCandidate[];
}

export interface BatchRoomsResult {
  createdCount: number;
  skippedCodes: string[];
  createdRoomIds: string[];
}

export interface BatchTemplateItemRecord {
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  trackingMode: "SERIALIZED" | "BULK";
  defaultQuantity: number;
  isEstimated: boolean;
}

export interface BatchRoomsTx {
  acquireOrgLock(organizationId: string): Promise<void>;
  checkCanManageRoomBatch(user: AuthUserContext, parentId: string): Promise<boolean>;
  findParentLocation(
    organizationId: string,
    parentId: string
  ): Promise<{ id: string; path: string; levelOrder: number } | null>;
  findRoomLocationType(
    organizationId: string
  ): Promise<{ id: string; levelOrder: number } | null>;
  findDefaultLocationStatus(organizationId: string): Promise<string | null>;
  findDefaultAssetStatus(organizationId: string): Promise<string | null>;
  findTemplate(
    organizationId: string,
    templateId: string
  ): Promise<{
    id: string;
    name: string;
    roomTypeId: string;
    items: BatchTemplateItemRecord[];
  } | null>;
  findExistingCodesUnderParent(
    organizationId: string,
    parentId: string,
    codes: string[]
  ): Promise<string[]>;
  findExistingAssetCodes(organizationId: string, assetCodes: string[]): Promise<string[]>;
  createLocation(data: {
    id: string;
    organizationId: string;
    parentId: string;
    path: string;
    typeId: string;
    roomTypeId: string;
    code: string;
    name: string;
    sortOrder: number;
    status: string;
  }): Promise<void>;
  createAssetStocks(
    rows: Array<{
      organizationId: string;
      categoryId: string;
      locationId: string;
      quantity: number;
      brokenQuantity: number;
      isEstimated: boolean;
    }>
  ): Promise<void>;
  createSerializedAssets(
    rows: Array<{
      organizationId: string;
      categoryId: string;
      locationId: string;
      assetCode: string;
      name: string;
      status: string;
    }>
  ): Promise<void>;
  createAssetMovements(
    rows: Array<{
      organizationId: string;
      categoryId: string;
      toLocationId: string;
      quantity: number;
      movementType: string;
      reason: string;
      performedById: string;
    }>
  ): Promise<void>;
  writeAudit(data: {
    organizationId: string;
    actorId: string;
    entityId: string;
    afterData: unknown;
  }): Promise<void>;
}

export interface BatchRoomsStore {
  runInTransaction<T>(fn: (tx: BatchRoomsTx) => Promise<T>): Promise<T>;
}

const prismaBatchRoomsStore: BatchRoomsStore = {
  runInTransaction(fn) {
    return prisma.$transaction(
      async (tx) => {
        const txScopeStore = createPrismaScopeStore(tx);
        const adapter: BatchRoomsTx = {
          async acquireOrgLock(organizationId) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`batch-rooms:${organizationId}`}))`;
          },
          async checkCanManageRoomBatch(user, parentId) {
            const [canLoc, canAsset] = await Promise.all([
              can(user, "location.manage", parentId, txScopeStore),
              can(user, "asset.manage", parentId, txScopeStore),
            ]);
            return canLoc && canAsset;
          },
          async findParentLocation(organizationId, parentId) {
            const row = await tx.location.findFirst({
              where: { id: parentId, organizationId },
              include: { locationType: { select: { levelOrder: true } } },
            });
            return row
              ? { id: row.id, path: row.path, levelOrder: row.locationType.levelOrder }
              : null;
          },
          async findRoomLocationType(organizationId) {
            return tx.locationType.findFirst({
              where: { organizationId, code: "ROOM", isActive: true },
              select: { id: true, levelOrder: true },
            });
          },
          async findDefaultLocationStatus(organizationId) {
            const st = await tx.systemStatus.findFirst({
              where: {
                organizationId,
                entityType: ENTITY_TYPE.LOCATION,
                isActive: true,
                isDefault: true,
              },
              select: { code: true },
            });
            return st?.code ?? null;
          },
          async findDefaultAssetStatus(organizationId) {
            const st = await tx.systemStatus.findFirst({
              where: {
                organizationId,
                entityType: ENTITY_TYPE.ASSET,
                isActive: true,
                isDefault: true,
              },
              select: { code: true },
            });
            return st?.code ?? null;
          },
          async findTemplate(organizationId, templateId) {
            const tpl = await tx.roomTemplate.findFirst({
              where: { id: templateId, organizationId, isActive: true },
              include: {
                items: {
                  include: {
                    category: {
                      select: {
                        id: true,
                        code: true,
                        name: true,
                        trackingMode: true,
                      },
                    },
                  },
                },
              },
            });
            if (!tpl) return null;
            return {
              id: tpl.id,
              name: tpl.name,
              roomTypeId: tpl.roomTypeId,
              items: tpl.items.map((i) => ({
                categoryId: i.categoryId,
                categoryCode: i.category.code,
                categoryName: i.category.name,
                trackingMode: i.category.trackingMode,
                defaultQuantity: i.defaultQuantity,
                isEstimated: i.isEstimated,
              })),
            };
          },
          async findExistingCodesUnderParent(organizationId, parentId, codes) {
            const rows = await tx.location.findMany({
              where: { organizationId, parentId, code: { in: codes } },
              select: { code: true },
            });
            return rows.map((r) => r.code);
          },
          async findExistingAssetCodes(organizationId, assetCodes) {
            if (assetCodes.length === 0) return [];
            const rows = await tx.asset.findMany({
              where: { organizationId, assetCode: { in: assetCodes } },
              select: { assetCode: true },
            });
            return rows.map((r) => r.assetCode);
          },
          async createLocation(data) {
            await tx.location.create({ data });
          },
          async createAssetStocks(rows) {
            if (rows.length > 0) {
              await tx.assetStock.createMany({ data: rows });
            }
          },
          async createSerializedAssets(rows) {
            for (let i = 0; i < rows.length; i += 100) {
              await tx.asset.createMany({ data: rows.slice(i, i + 100) });
            }
          },
          async createAssetMovements(rows) {
            if (rows.length > 0) {
              await tx.assetMovement.createMany({ data: rows });
            }
          },
          async writeAudit(data) {
            await recordAuditLog(
              {
                organizationId: data.organizationId,
                actorId: data.actorId,
                action: "BATCH_CREATE_ROOMS",
                entityType: ENTITY_TYPE.LOCATION,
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

export function buildRoomCandidates(
  codePrefix: string,
  startNumber: number,
  endNumber: number,
  numberPadding: number
): Array<{ code: string; name: string; sortOrder: number }> {
  const total = endNumber - startNumber + 1;
  if (total <= 0 || total > MAX_BATCH_ROOMS) {
    throw new Error(`Số lượng phòng mỗi lần sinh phải từ 1 đến ${MAX_BATCH_ROOMS}.`);
  }

  const list: Array<{ code: string; name: string; sortOrder: number }> = [];
  for (let n = startNumber; n <= endNumber; n++) {
    const padded = String(n).padStart(numberPadding, "0");
    const code = `${codePrefix}${padded}`;
    list.push({
      code,
      name: `Phòng ${code}`,
      sortOrder: n,
    });
  }
  return list;
}

export async function previewBatchRooms(
  user: AuthUserContext,
  input: BatchCreateRoomsInput
): Promise<BatchRoomsPreview> {
  const [canLoc, canAsset] = await Promise.all([
    can(user, "location.manage", input.parentId),
    can(user, "asset.manage", input.parentId),
  ]);
  if (!canLoc || !canAsset) {
    throw new Error("Bạn không có quyền sinh phòng hàng loạt trong phạm vi này.");
  }

  const candidates = buildRoomCandidates(
    input.codePrefix,
    input.startNumber,
    input.endNumber,
    input.numberPadding
  );

  const existing = await prisma.location.findMany({
    where: {
      organizationId: user.organizationId,
      parentId: input.parentId,
      code: { in: candidates.map((c) => c.code) },
    },
    select: { code: true },
  });
  const dupSet = new Set(existing.map((e) => e.code));

  return {
    totalRequested: candidates.length,
    toCreateCount: candidates.length - dupSet.size,
    duplicateCodes: candidates.filter((c) => dupSet.has(c.code)).map((c) => c.code),
    items: candidates.map((c) => ({
      code: c.code,
      name: c.name,
      exists: dupSet.has(c.code),
    })),
  };
}

/**
 * Sinh hàng loạt phòng từ mẫu phòng trong MỘT transaction duy nhất:
 * - Khóa tư vấn theo tổ chức + kiểm tra quyền location.manage & asset.manage bên trong transaction.
 * - Kiểm tra trùng mã phòng: mặc định từ chối cả lô (rollback); nếu skipExisting = true thì bỏ qua phòng đã có.
 * - Tạo locations, asset_stocks (BULK) và assets + asset_movements (SERIALIZED) theo mẫu.
 */
export async function batchCreateRooms(
  user: AuthUserContext,
  input: BatchCreateRoomsInput,
  store: BatchRoomsStore = prismaBatchRoomsStore
): Promise<BatchRoomsResult> {
  const candidates = buildRoomCandidates(
    input.codePrefix,
    input.startNumber,
    input.endNumber,
    input.numberPadding
  );

  return store.runInTransaction(async (tx) => {
    await tx.acquireOrgLock(user.organizationId);

    const allowed = await tx.checkCanManageRoomBatch(user, input.parentId);
    if (!allowed) {
      throw new Error("Bạn không có quyền sinh phòng và tài sản trong phạm vi cha này.");
    }

    const [parent, roomLocType, defaultLocStatus, defaultAssetStatus, template] = await Promise.all([
      tx.findParentLocation(user.organizationId, input.parentId),
      tx.findRoomLocationType(user.organizationId),
      tx.findDefaultLocationStatus(user.organizationId),
      tx.findDefaultAssetStatus(user.organizationId),
      tx.findTemplate(user.organizationId, input.templateId),
    ]);

    if (!parent) {
      throw new Error("Vị trí cha không tồn tại trong tổ chức.");
    }
    if (!roomLocType) {
      throw new Error("Chưa cấu hình loại vị trí Phòng (ROOM).");
    }
    if (roomLocType.levelOrder <= parent.levelOrder) {
      throw new Error("Vị trí cha được chọn không thể chứa cấp Phòng.");
    }
    if (!defaultLocStatus || !defaultAssetStatus) {
      throw new Error("Chưa cấu hình trạng thái mặc định cho vị trí hoặc tài sản.");
    }
    if (!template) {
      throw new Error("Mẫu phòng không tồn tại hoặc đã ngừng dùng.");
    }

    const existingCodes = await tx.findExistingCodesUnderParent(
      user.organizationId,
      parent.id,
      candidates.map((c) => c.code)
    );
    const dupSet = new Set(existingCodes);

    if (dupSet.size > 0 && !input.skipExisting) {
      throw new Error(
        `Có ${dupSet.size} phòng trùng mã đã tồn tại: ${existingCodes.join(", ")}. Đã hủy toàn bộ lô.`
      );
    }

    const toCreate = candidates.filter((c) => !dupSet.has(c.code));
    if (toCreate.length === 0) {
      return {
        createdCount: 0,
        skippedCodes: existingCodes,
        createdRoomIds: [],
      };
    }

    const stockRows: Array<{
      organizationId: string;
      categoryId: string;
      locationId: string;
      quantity: number;
      brokenQuantity: number;
      isEstimated: boolean;
    }> = [];
    const serializedRows: Array<{
      organizationId: string;
      categoryId: string;
      locationId: string;
      assetCode: string;
      name: string;
      status: string;
    }> = [];
    const movementRows: Array<{
      organizationId: string;
      categoryId: string;
      toLocationId: string;
      quantity: number;
      movementType: string;
      reason: string;
      performedById: string;
    }> = [];

    const createdRoomIds: string[] = [];

    for (const room of toCreate) {
      const roomId = `loc_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const roomPath = buildLocationPath(parent.path, roomId);

      await tx.createLocation({
        id: roomId,
        organizationId: user.organizationId,
        parentId: parent.id,
        path: roomPath,
        typeId: roomLocType.id,
        roomTypeId: template.roomTypeId,
        code: room.code,
        name: room.name,
        sortOrder: room.sortOrder,
        status: defaultLocStatus,
      });

      createdRoomIds.push(roomId);

      for (const item of template.items) {
        if (item.trackingMode === "BULK") {
          stockRows.push({
            organizationId: user.organizationId,
            categoryId: item.categoryId,
            locationId: roomId,
            quantity: item.defaultQuantity,
            brokenQuantity: 0,
            isEstimated: item.isEstimated,
          });
        } else {
          const qty = input.serializedQuantities[item.categoryId] ?? item.defaultQuantity;
          if (qty > 0) {
            const cleanRoomCode = room.code.replace(/[^a-zA-Z0-9]/g, "");
            for (let idx = 1; idx <= qty; idx++) {
              serializedRows.push({
                organizationId: user.organizationId,
                categoryId: item.categoryId,
                locationId: roomId,
                assetCode: `${cleanRoomCode}-${item.categoryCode}-${idx}`,
                name: `${item.categoryName} ${idx} (${room.code})`,
                status: defaultAssetStatus,
              });
            }
            movementRows.push({
              organizationId: user.organizationId,
              categoryId: item.categoryId,
              toLocationId: roomId,
              quantity: qty,
              movementType: "CREATED",
              reason: `Sinh theo mẫu phòng ${template.name}`,
              performedById: user.id,
            });
          }
        }
      }
    }

    if (serializedRows.length > 0) {
      const existingAssetCodes = await tx.findExistingAssetCodes(
        user.organizationId,
        serializedRows.map((a) => a.assetCode)
      );
      if (existingAssetCodes.length > 0) {
        throw new Error(
          `Trùng mã tài sản định danh đã tồn tại: ${existingAssetCodes.slice(0, 10).join(", ")}.`
        );
      }
    }

    await tx.createAssetStocks(stockRows);
    await tx.createSerializedAssets(serializedRows);
    await tx.createAssetMovements(movementRows);

    await tx.writeAudit({
      organizationId: user.organizationId,
      actorId: user.id,
      entityId: parent.id,
      afterData: {
        templateId: template.id,
        createdCount: toCreate.length,
        skippedCount: existingCodes.length,
        stockRowsCount: stockRows.length,
        serializedAssetsCount: serializedRows.length,
      },
    });

    return {
      createdCount: toCreate.length,
      skippedCodes: existingCodes,
      createdRoomIds,
    };
  });
}
