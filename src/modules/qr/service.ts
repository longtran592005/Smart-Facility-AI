import { randomBytes } from "node:crypto";
import { ENTITY_TYPE } from "@/lib/constants";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { can, scopedAssetFilter, scopedLocationFilter, type AuthUserContext } from "@/modules/auth/service";

const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/**
 * Sinh token công khai an toàn bằng crypto.randomBytes (base62, tối thiểu 16 ký tự).
 * Dùng rejection sampling (< 248 = 62 * 4) để loại bỏ modulo bias.
 */
export function generatePublicToken(length = 16): string {
  const targetLen = Math.max(16, length);
  let result = "";
  while (result.length < targetLen) {
    const bytes = randomBytes(targetLen * 2);
    for (let i = 0; i < bytes.length && result.length < targetLen; i++) {
      const b = bytes[i];
      if (b < 248) {
        result += BASE62_ALPHABET[b % 62];
      }
    }
  }
  return result;
}

export type PublicTokenResolution =
  | {
      kind: "ASSET";
      id: string;
      organizationId: string;
      locationId: string;
      assetCode: string;
      name: string;
      status: string;
      statusName: string;
      statusColor: string;
      roomCode: string;
      roomName: string;
    }
  | {
      kind: "LOCATION";
      id: string;
      organizationId: string;
      code: string;
      name: string;
      status: string;
      statusName: string;
      statusColor: string;
      categories: Array<{
        id: string;
        code: string;
        name: string;
        trackingMode: "SERIALIZED" | "BULK";
      }>;
    };

export interface PublicTokenStore {
  findAssetByToken(token: string): Promise<{
    id: string;
    organizationId: string;
    locationId?: string;
    assetCode: string;
    name: string;
    status: string;
    location: { id?: string; code: string; name: string };
  } | null>;
  findLocationByToken(token: string): Promise<{
    id: string;
    organizationId: string;
    code: string;
    name: string;
    status: string;
  } | null>;
  findStatusDisplay(
    organizationId: string,
    entityType: string,
    code: string
  ): Promise<{ name: string; color: string } | null>;
  findActiveCategories(organizationId: string): Promise<
    Array<{
      id: string;
      code: string;
      name: string;
      trackingMode: "SERIALIZED" | "BULK";
    }>
  >;
}

const prismaPublicTokenStore: PublicTokenStore = {
  async findAssetByToken(token) {
    return prisma.asset.findUnique({
      where: { publicToken: token },
      select: {
        id: true,
        organizationId: true,
        locationId: true,
        assetCode: true,
        name: true,
        status: true,
        location: { select: { id: true, code: true, name: true } },
      },
    });
  },
  async findLocationByToken(token) {
    return prisma.location.findUnique({
      where: { publicToken: token },
      select: {
        id: true,
        organizationId: true,
        code: true,
        name: true,
        status: true,
      },
    });
  },
  async findStatusDisplay(organizationId, entityType, code) {
    return prisma.systemStatus.findUnique({
      where: {
        organizationId_entityType_code: { organizationId, entityType, code },
      },
      select: { name: true, color: true },
    });
  },
  async findActiveCategories(organizationId) {
    return prisma.assetCategory.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, code: true, name: true, trackingMode: true },
      orderBy: { name: "asc" },
    });
  },
};

/**
 * Tra cứu thông tin tối thiểu theo `public_token` cho trang công khai `/q/[token]`.
 * Tuyệt đối không trả về cấu trúc cây, thông tin người dùng, chi phí hay ghi chú nội bộ.
 */
export async function resolvePublicToken(
  token: string,
  store: PublicTokenStore = prismaPublicTokenStore
): Promise<PublicTokenResolution | null> {
  const normalized = token.trim();
  if (!/^[0-9A-Za-z]{16,64}$/.test(normalized)) {
    return null;
  }

  const [asset, location] = await Promise.all([
    store.findAssetByToken(normalized),
    store.findLocationByToken(normalized),
  ]);

  if (asset) {
    const st = await store.findStatusDisplay(
      asset.organizationId,
      ENTITY_TYPE.ASSET,
      asset.status
    );
    return {
      kind: "ASSET",
      id: asset.id,
      organizationId: asset.organizationId,
      locationId: asset.locationId ?? asset.location.id ?? "",
      assetCode: asset.assetCode,
      name: asset.name,
      status: asset.status,
      statusName: st?.name ?? asset.status,
      statusColor: st?.color ?? "#64748b",
      roomCode: asset.location.code,
      roomName: asset.location.name,
    };
  }

  if (location) {
    const [st, categories] = await Promise.all([
      store.findStatusDisplay(location.organizationId, ENTITY_TYPE.LOCATION, location.status),
      store.findActiveCategories(location.organizationId),
    ]);
    return {
      kind: "LOCATION",
      id: location.id,
      organizationId: location.organizationId,
      code: location.code,
      name: location.name,
      status: location.status,
      statusName: st?.name ?? location.status,
      statusColor: st?.color ?? "#64748b",
      categories,
    };
  }

  return null;
}

/**
 * Sinh `public_token` còn thiếu theo lô cho toàn bộ phòng và tài sản trong tổ chức (idempotent).
 */
export async function backfillMissingPublicTokens(
  user: AuthUserContext
): Promise<{ updatedLocations: number; updatedAssets: number }> {
  const allowed = await can(user, "qr.manage", null);
  if (!allowed) {
    throw new Error("Bạn không có quyền sinh mã QR hàng loạt.");
  }

  const BATCH_SIZE = 100;
  let updatedLocations = 0;
  let updatedAssets = 0;

  while (true) {
    const locs = await prisma.location.findMany({
      where: { organizationId: user.organizationId, publicToken: null },
      select: { id: true },
      take: BATCH_SIZE,
    });
    if (locs.length === 0) break;

    await prisma.$transaction(
      locs.map((l) =>
        prisma.location.update({
          where: { id: l.id },
          data: { publicToken: generatePublicToken(16) },
        })
      )
    );
    updatedLocations += locs.length;
  }

  while (true) {
    const assets = await prisma.asset.findMany({
      where: { organizationId: user.organizationId, publicToken: null },
      select: { id: true },
      take: BATCH_SIZE,
    });
    if (assets.length === 0) break;

    await prisma.$transaction(
      assets.map((a) =>
        prisma.asset.update({
          where: { id: a.id },
          data: { publicToken: generatePublicToken(16) },
        })
      )
    );
    updatedAssets += assets.length;
  }

  if (updatedLocations > 0 || updatedAssets > 0) {
    await recordAuditLog({
      organizationId: user.organizationId,
      actorId: user.id,
      action: "BACKFILL_PUBLIC_TOKENS",
      entityType: "QR_TOKEN",
      entityId: user.organizationId,
      afterData: { updatedLocations, updatedAssets },
    });
  }

  return { updatedLocations, updatedAssets };
}

/**
 * Thu hồi token QR cũ và cấp token mới cho một phòng hoặc tài sản (khi tem bị lộ/hỏng).
 */
export async function rotatePublicToken(
  user: AuthUserContext,
  targetType: "ASSET" | "LOCATION",
  targetId: string
): Promise<{ newToken: string }> {
  if (targetType === "LOCATION") {
    const allowed = await can(user, "qr.manage", targetId);
    if (!allowed) {
      throw new Error("Bạn không có quyền thu hồi mã QR của vị trí này.");
    }

    const newToken = generatePublicToken(16);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.location.findFirst({
        where: { id: targetId, organizationId: user.organizationId },
        select: { id: true, code: true, publicToken: true },
      });
      if (!existing) {
        throw new Error("Vị trí không tồn tại.");
      }

      await tx.location.update({
        where: { id: existing.id },
        data: { publicToken: newToken },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "ROTATE_QR_TOKEN",
          entityType: ENTITY_TYPE.LOCATION,
          entityId: existing.id,
          beforeData: { hadToken: Boolean(existing.publicToken) },
          afterData: { rotated: true },
        },
        tx
      );
    });

    return { newToken };
  }

  const asset = await prisma.asset.findFirst({
    where: { id: targetId, organizationId: user.organizationId },
    select: { id: true, locationId: true, publicToken: true },
  });
  if (!asset) {
    throw new Error("Tài sản không tồn tại.");
  }

  const allowed = await can(user, "qr.manage", asset.locationId);
  if (!allowed) {
    throw new Error("Bạn không có quyền thu hồi mã QR của tài sản này.");
  }

  const newToken = generatePublicToken(16);
  await prisma.$transaction(async (tx) => {
    await tx.asset.update({
      where: { id: asset.id },
      data: { publicToken: newToken },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "ROTATE_QR_TOKEN",
        entityType: ENTITY_TYPE.ASSET,
        entityId: asset.id,
        beforeData: { hadToken: Boolean(asset.publicToken) },
        afterData: { rotated: true },
      },
      tx
    );
  });

  return { newToken };
}

export async function listQrPrintableData(
  user: AuthUserContext,
  params: { selectedScopePath?: string | null; locationId?: string; search?: string }
) {
  const allowed = await can(user, "qr.manage", params.locationId ?? null);
  const [locFilter, assetFilter] = await Promise.all([
    scopedLocationFilter(user),
    scopedAssetFilter(user),
  ]);

  const [locations, assets, missingLocCount, missingAssetCount] = await Promise.all([
    prisma.location.findMany({
      where: {
        AND: [
          locFilter,
          ...(params.selectedScopePath
            ? [{ path: { startsWith: params.selectedScopePath } }]
            : []),
        ],
      },
      select: { id: true, code: true, name: true, publicToken: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    }),
    prisma.asset.findMany({
      where: {
        AND: [
          assetFilter,
          ...(params.selectedScopePath
            ? [{ location: { path: { startsWith: params.selectedScopePath } } }]
            : []),
          ...(params.locationId ? [{ locationId: params.locationId }] : []),
          ...(params.search?.trim()
            ? [{ assetCode: { contains: params.search.trim(), mode: "insensitive" as const } }]
            : []),
        ],
      },
      select: {
        id: true,
        assetCode: true,
        name: true,
        publicToken: true,
        location: { select: { id: true, code: true, name: true } },
      },
      orderBy: { assetCode: "asc" },
      take: 240,
    }),
    prisma.location.count({
      where: { organizationId: user.organizationId, publicToken: null },
    }),
    prisma.asset.count({
      where: { organizationId: user.organizationId, publicToken: null },
    }),
  ]);

  return {
    canManage: allowed || locations.length > 0,
    locations,
    assets,
    missingLocCount,
    missingAssetCount,
  };
}
