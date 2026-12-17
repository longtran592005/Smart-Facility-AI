import { randomUUID } from "node:crypto";
import { ENTITY_TYPE } from "@/lib/constants";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  type AuthUserContext,
} from "@/modules/auth/service";
import { generatePublicToken } from "@/modules/qr/service";
import { MAX_BATCH_ROOMS, type BatchCreateRoomsInput } from "./schema";
import { buildLocationPath } from "./service";

export interface GeneratedRoomCandidate {
  code: string;
  name: string;
  exists: boolean;
  assetCodeConflicts: string[];
}

export interface BatchRoomsPreview {
  totalRequested: number;
  toCreateCount: number;
  duplicateCodes: string[];
  assetConflictRooms: string[];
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
  categoryShortCode: string | null;
  categoryCodePattern: string | null;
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
  createLocationsBatch(
    rows: Array<{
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
      publicToken: string;
    }>
  ): Promise<void>;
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
      publicToken: string;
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
                        shortCode: true,
                        codePattern: true,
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
                categoryShortCode: i.category.shortCode,
                categoryCodePattern: i.category.codePattern,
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
          async createLocationsBatch(rows) {
            for (let i = 0; i < rows.length; i += 100) {
              await tx.location.createMany({ data: rows.slice(i, i + 100) });
            }
          },
          async createAssetStocks(rows) {
            for (let i = 0; i < rows.length; i += 200) {
              await tx.assetStock.createMany({ data: rows.slice(i, i + 200) });
            }
          },
          async createSerializedAssets(rows) {
            for (let i = 0; i < rows.length; i += 100) {
              await tx.asset.createMany({ data: rows.slice(i, i + 100) });
            }
          },
          async createAssetMovements(rows) {
            for (let i = 0; i < rows.length; i += 200) {
              await tx.assetMovement.createMany({ data: rows.slice(i, i + 200) });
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

/**
 * Sinh mã tài sản theo `code_pattern` cấu hình ở `asset_categories`.
 * Mặc định `{ROOM}-{SHORT}{N}` (vd: phòng `F3.05`, shortCode `MC`, n=1 -> `F305-MC1`).
 */
export function formatAssetCodeFromPattern(params: {
  codePattern: string | null;
  roomCode: string;
  categoryCode: string;
  shortCode: string | null;
  index: number;
}): string {
  const cleanRoom = params.roomCode.replace(/[^a-zA-Z0-9]/g, "");
  const short = (params.shortCode?.trim() || params.categoryCode).toUpperCase();
  const pattern = params.codePattern?.trim() || "{ROOM}-{SHORT}{N}";

  return pattern
    .replaceAll("{ROOM}", cleanRoom)
    .replaceAll("{SHORT}", short)
    .replaceAll("{CAT}", params.categoryCode)
    .replaceAll("{N}", String(params.index));
}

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

  const [existing, template] = await Promise.all([
    prisma.location.findMany({
      where: {
        organizationId: user.organizationId,
        parentId: input.parentId,
        code: { in: candidates.map((c) => c.code) },
      },
      select: { code: true },
    }),
    prisma.roomTemplate.findFirst({
      where: { id: input.templateId, organizationId: user.organizationId, isActive: true },
      include: {
        items: {
          include: {
            category: {
              select: {
                id: true,
                code: true,
                shortCode: true,
                codePattern: true,
                trackingMode: true,
              },
            },
          },
        },
      },
    }),
  ]);
  const dupSet = new Set(existing.map((e) => e.code));

  const assetCodesByRoom = new Map<string, string[]>();
  const allPlannedAssetCodes: string[] = [];

  if (template) {
    const serializedItems = template.items.filter((i) => i.category.trackingMode === "SERIALIZED");
    for (const room of candidates) {
      const codes: string[] = [];
      for (const item of serializedItems) {
        const qty = input.serializedQuantities[item.categoryId] ?? item.defaultQuantity;
        for (let idx = 1; idx <= qty; idx++) {
          const code = formatAssetCodeFromPattern({
            codePattern: item.category.codePattern,
            roomCode: room.code,
            categoryCode: item.category.code,
            shortCode: item.category.shortCode,
            index: idx,
          });
          codes.push(code);
          allPlannedAssetCodes.push(code);
        }
      }
      assetCodesByRoom.set(room.code, codes);
    }
  }

  const existingAssets =
    allPlannedAssetCodes.length > 0
      ? await prisma.asset.findMany({
          where: {
            organizationId: user.organizationId,
            assetCode: { in: allPlannedAssetCodes },
          },
          select: { assetCode: true },
        })
      : [];
  const existingAssetSet = new Set(existingAssets.map((a) => a.assetCode));

  const items: GeneratedRoomCandidate[] = candidates.map((c) => {
    const conflicts = (assetCodesByRoom.get(c.code) ?? []).filter((code) =>
      existingAssetSet.has(code)
    );
    return {
      code: c.code,
      name: c.name,
      exists: dupSet.has(c.code),
      assetCodeConflicts: conflicts,
    };
  });

  const duplicateCodes = items.filter((i) => i.exists).map((i) => i.code);
  const assetConflictRooms = items
    .filter((i) => !i.exists && i.assetCodeConflicts.length > 0)
    .map((i) => i.code);

  return {
    totalRequested: items.length,
    toCreateCount: items.filter((i) => !i.exists && i.assetCodeConflicts.length === 0).length,
    duplicateCodes,
    assetConflictRooms,
    items,
  };
}

/**
 * Sinh hàng loạt phòng từ mẫu phòng trong MỘT transaction duy nhất:
 * - Khóa tư vấn theo tổ chức + kiểm tra quyền location.manage & asset.manage bên trong transaction.
 * - Tạo trước id (`loc_...` thay vì cuid() của Prisma để biết trước id/path trong bộ nhớ và chèn cả lô bằng createMany).
 * - Kiểm tra trùng mã phòng và trùng mã tài sản kèm theo:
 *   + skipExisting = false => từ chối cả lô (rollback).
 *   + skipExisting = true  => bỏ qua cả phòng trùng mã hoặc phòng có mã tài sản kèm theo bị trùng (không sửa phòng cũ).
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
    const dupRoomSet = new Set(existingCodes);

    if (dupRoomSet.size > 0 && !input.skipExisting) {
      throw new Error(
        `Có ${dupRoomSet.size} phòng trùng mã đã tồn tại: ${existingCodes.join(", ")}. Đã hủy toàn bộ lô.`
      );
    }

    // Chuẩn bị trước id (loc_...) và path trong bộ nhớ cho toàn bộ phòng chưa trùng mã
    const plannedAssetsByRoom = new Map<
      string,
      Array<{
        categoryId: string;
        assetCode: string;
        name: string;
      }>
    >();
    const allPlannedAssetCodes: string[] = [];

    for (const room of candidates) {
      if (dupRoomSet.has(room.code)) continue;
      const roomAssets: Array<{ categoryId: string; assetCode: string; name: string }> = [];
      for (const item of template.items) {
        if (item.trackingMode !== "SERIALIZED") continue;
        const qty = input.serializedQuantities[item.categoryId] ?? item.defaultQuantity;
        for (let idx = 1; idx <= qty; idx++) {
          const assetCode = formatAssetCodeFromPattern({
            codePattern: item.categoryCodePattern,
            roomCode: room.code,
            categoryCode: item.categoryCode,
            shortCode: item.categoryShortCode,
            index: idx,
          });
          roomAssets.push({
            categoryId: item.categoryId,
            assetCode,
            name: `${item.categoryName} ${idx} (${room.code})`,
          });
          allPlannedAssetCodes.push(assetCode);
        }
      }
      plannedAssetsByRoom.set(room.code, roomAssets);
    }

    const existingAssetCodes = await tx.findExistingAssetCodes(
      user.organizationId,
      allPlannedAssetCodes
    );
    const existingAssetSet = new Set(existingAssetCodes);

    if (existingAssetSet.size > 0 && !input.skipExisting) {
      throw new Error(
        `Trùng mã tài sản định danh đã tồn tại: ${existingAssetCodes.slice(0, 10).join(", ")}. Đã hủy toàn bộ lô.`
      );
    }

    const skippedCodes: string[] = [...existingCodes];
    const locationRows: Array<{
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
      publicToken: string;
    }> = [];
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
      publicToken: string;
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

    for (const room of candidates) {
      if (dupRoomSet.has(room.code)) continue;

      const roomAssets = plannedAssetsByRoom.get(room.code) ?? [];
      const hasAssetConflict = roomAssets.some((a) => existingAssetSet.has(a.assetCode));
      if (hasAssetConflict) {
        // Khi skipExisting = true, bỏ qua toàn bộ phòng có mã tài sản kèm theo bị trùng
        skippedCodes.push(`${room.code} (trùng mã tài sản)`);
        continue;
      }

      // Tự sinh id dạng loc_<20 hex> thay vì chờ DB/Prisma tạo cuid() ở mỗi lần create(),
      // giúp tính sẵn materialized path (/.../loc_.../) trong bộ nhớ và chèn cả lô bằng createMany.
      const roomId = `loc_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const roomPath = buildLocationPath(parent.path, roomId);

      locationRows.push({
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
        publicToken: generatePublicToken(16),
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

      for (const asset of roomAssets) {
        serializedRows.push({
          organizationId: user.organizationId,
          categoryId: asset.categoryId,
          locationId: roomId,
          assetCode: asset.assetCode,
          name: asset.name,
          status: defaultAssetStatus,
          publicToken: generatePublicToken(16),
        });
      }
    }

    if (locationRows.length === 0) {
      return {
        createdCount: 0,
        skippedCodes,
        createdRoomIds: [],
      };
    }

    await tx.createLocationsBatch(locationRows);
    await tx.createAssetStocks(stockRows);
    await tx.createSerializedAssets(serializedRows);
    await tx.createAssetMovements(movementRows);

    await tx.writeAudit({
      organizationId: user.organizationId,
      actorId: user.id,
      entityId: parent.id,
      afterData: {
        templateId: template.id,
        createdCount: locationRows.length,
        skippedCount: skippedCodes.length,
        stockRowsCount: stockRows.length,
        serializedAssetsCount: serializedRows.length,
      },
    });

    return {
      createdCount: locationRows.length,
      skippedCodes,
      createdRoomIds,
    };
  });
}
