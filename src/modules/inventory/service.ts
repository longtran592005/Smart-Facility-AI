import { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import {
  ASSET_STATUS,
  INVENTORY_RECORD_RESULT,
  INVENTORY_SESSION_STATUS,
  MOVEMENT_TYPE,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedLocationFilter,
  type AuthUserContext,
} from "@/modules/auth/service";
import { notifyUsersInLocationScope } from "@/modules/notifications/service";
import {
  createInventorySessionSchema,
  saveInventoryDraftSchema,
  sessionIdInputSchema,
  type CreateInventorySessionInput,
  type SaveInventoryDraftInput,
} from "./schema";

export class InventoryServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "INVENTORY_ERROR") {
    super(message);
    this.name = "InventoryServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const DEFAULT_MAX_RECORDS_PER_SESSION = 2000;

export async function listScopedInventorySessions(user: AuthUserContext) {
  const [canRead, canPerform, canManage] = await Promise.all([
    can(user, "inventory.read", null),
    can(user, "inventory.perform", null),
    can(user, "inventory.manage", null),
  ]);

  if (!canRead && !canPerform && !canManage) {
    return { sessions: [], canCreate: false, canManage: false };
  }

  const locationFilter = await scopedLocationFilter(user);
  const sessions = await prisma.inventorySession.findMany({
    where: {
      organizationId: user.organizationId,
      location: locationFilter,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      location: { select: { id: true, code: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      _count: { select: { records: true } },
    },
  });

  return {
    sessions,
    canCreate: canPerform || canManage,
    canManage,
  };
}

export async function createInventorySession(
  user: AuthUserContext,
  rawInput: CreateInventorySessionInput
) {
  const input = createInventorySessionSchema.parse(rawInput);

  try {
    return await prisma.$transaction(
      async (tx) => {
        const scopeStore = createPrismaScopeStore(tx);
        const [canPerform, canManage] = await Promise.all([
          can(user, "inventory.perform", input.locationId, scopeStore),
          can(user, "inventory.manage", input.locationId, scopeStore),
        ]);
        if (!canPerform && !canManage) {
          throw new InventoryServiceError(
            "Bạn không có quyền mở đợt kiểm kê cho phạm vi này.",
            403,
            "FORBIDDEN"
          );
        }

        const rootLocation = await tx.location.findFirst({
          where: { id: input.locationId, organizationId: user.organizationId },
          select: { id: true, path: true, code: true, name: true },
        });
        if (!rootLocation) {
          throw new InventoryServiceError(
            "Không tìm thấy vị trí cần kiểm kê.",
            404,
            "LOCATION_NOT_FOUND"
          );
        }

        // Khóa tư vấn theo locationId để đồng bộ với kiểm tra trùng đợt OPEN/SUBMITTED
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inv:${rootLocation.id}`}))`;

        const cfgRow = await tx.appSetting.findUnique({
          where: {
            organizationId_key: {
              organizationId: user.organizationId,
              key: "inventory_config",
            },
          },
        });
        const maxRecords =
          typeof (cfgRow?.value as { maxRecordsPerSession?: unknown } | null)
            ?.maxRecordsPerSession === "number"
            ? Number(
                (cfgRow?.value as { maxRecordsPerSession: number })
                  .maxRecordsPerSession
              )
            : DEFAULT_MAX_RECORDS_PER_SESSION;

        const branchLocations = await tx.location.findMany({
          where: {
            organizationId: user.organizationId,
            path: { startsWith: rootLocation.path },
          },
          select: { id: true },
        });
        const branchLocIds = branchLocations.map((l) => l.id);

        const [assets, stocks] = await Promise.all([
          tx.asset.findMany({
            where: {
              organizationId: user.organizationId,
              locationId: { in: branchLocIds },
            },
            select: {
              id: true,
              locationId: true,
              categoryId: true,
              status: true,
            },
          }),
          tx.assetStock.findMany({
            where: {
              organizationId: user.organizationId,
              locationId: { in: branchLocIds },
            },
            select: {
              locationId: true,
              categoryId: true,
              quantity: true,
              brokenQuantity: true,
            },
          }),
        ]);

        const totalRecords = assets.length + stocks.length;
        if (totalRecords > maxRecords) {
          throw new InventoryServiceError(
            `Phạm vi này có ${totalRecords} dòng tài sản, vượt quá giới hạn ${maxRecords} dòng mỗi đợt kiểm kê. Vui lòng chia theo tầng hoặc phòng.`,
            400,
            "INVENTORY_LIMIT_EXCEEDED"
          );
        }

        const session = await tx.inventorySession.create({
          data: {
            organizationId: user.organizationId,
            locationId: rootLocation.id,
            status: INVENTORY_SESSION_STATUS.OPEN,
            createdById: user.id,
            note: input.note ?? null,
          },
        });

        // Chụp snapshot trạng thái và số lượng tại thời điểm mở đợt
        const recordRows = [
          ...assets.map((a) => ({
            organizationId: user.organizationId,
            sessionId: session.id,
            locationId: a.locationId,
            assetId: a.id,
            categoryId: a.categoryId,
            expectedQty: 1,
            expectedBrokenQty: null,
            expectedStatus: a.status,
            result: INVENTORY_RECORD_RESULT.UNCOUNTED,
          })),
          ...stocks.map((s) => ({
            organizationId: user.organizationId,
            sessionId: session.id,
            locationId: s.locationId,
            assetId: null,
            categoryId: s.categoryId,
            expectedQty: s.quantity,
            expectedBrokenQty: s.brokenQuantity,
            expectedStatus: null,
            result: INVENTORY_RECORD_RESULT.UNCOUNTED,
          })),
        ];

        for (let i = 0; i < recordRows.length; i += 500) {
          await tx.inventoryRecord.createMany({
            data: recordRows.slice(i, i + 500),
          });
        }

        await recordAuditLog(
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "CREATE_INVENTORY_SESSION",
            entityType: "INVENTORY_SESSION",
            entityId: session.id,
            afterData: {
              locationId: rootLocation.id,
              locationCode: rootLocation.code,
              recordCount: totalRecords,
            },
          },
          tx
        );

        return session;
      },
      { maxWait: 5000, timeout: 20000 }
    );
  } catch (error) {
    if (error instanceof InventoryServiceError) throw error;
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new InventoryServiceError(
        "Phòng/vị trí này đang có một đợt kiểm kê chưa hoàn tất (OPEN hoặc SUBMITTED).",
        409,
        "OPEN_SESSION_EXISTS"
      );
    }
    throw error;
  }
}

export async function getInventorySessionDetail(
  user: AuthUserContext,
  sessionId: string
) {
  const session = await prisma.inventorySession.findFirst({
    where: { id: sessionId, organizationId: user.organizationId },
    include: {
      location: { select: { id: true, code: true, name: true, path: true } },
      createdBy: { select: { id: true, name: true } },
      submittedBy: { select: { id: true, name: true } },
      appliedBy: { select: { id: true, name: true } },
    },
  });
  if (!session) {
    throw new InventoryServiceError(
      "Không tìm thấy đợt kiểm kê.",
      404,
      "SESSION_NOT_FOUND"
    );
  }

  const [canRead, canPerform, canManage] = await Promise.all([
    can(user, "inventory.read", session.locationId),
    can(user, "inventory.perform", session.locationId),
    can(user, "inventory.manage", session.locationId),
  ]);

  if (!canRead && !canPerform && !canManage) {
    throw new InventoryServiceError(
      "Bạn không có quyền xem đợt kiểm kê này.",
      403,
      "FORBIDDEN"
    );
  }

  const [records, groups, allRoomsInOrg] = await Promise.all([
    prisma.inventoryRecord.findMany({
      where: { sessionId: session.id, organizationId: user.organizationId },
      orderBy: [{ locationId: "asc" }, { id: "asc" }],
      include: {
        location: { select: { id: true, code: true, name: true } },
        asset: { select: { id: true, assetCode: true, name: true, status: true } },
        category: { select: { id: true, code: true, name: true, trackingMode: true } },
      },
    }),
    prisma.assetGroup.findMany({
      where: {
        organizationId: user.organizationId,
        location: { path: { startsWith: session.location.path } },
        isActive: true,
      },
      orderBy: { code: "asc" },
      include: { members: { select: { assetId: true } } },
    }),
    prisma.location.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
      take: 200,
    }),
  ]);

  return {
    session,
    records,
    groups,
    allRoomsInOrg,
    permissions: {
      canPerform: canPerform || canManage,
      canManage,
    },
  };
}

export async function saveInventoryDraft(
  user: AuthUserContext,
  rawInput: SaveInventoryDraftInput
) {
  const input = saveInventoryDraftSchema.parse(rawInput);

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const session = await tx.inventorySession.findFirst({
      where: { id: input.sessionId, organizationId: user.organizationId },
      select: { id: true, locationId: true, status: true },
    });
    if (!session) {
      throw new InventoryServiceError(
        "Không tìm thấy đợt kiểm kê.",
        404,
        "SESSION_NOT_FOUND"
      );
    }
    if (session.status !== INVENTORY_SESSION_STATUS.OPEN) {
      throw new InventoryServiceError(
        "Đợt kiểm kê không còn ở trạng thái mở (OPEN), không thể sửa.",
        400,
        "SESSION_LOCKED"
      );
    }

    const [canPerform, canManage] = await Promise.all([
      can(user, "inventory.perform", session.locationId, scopeStore),
      can(user, "inventory.manage", session.locationId, scopeStore),
    ]);
    if (!canPerform && !canManage) {
      throw new InventoryServiceError(
        "Bạn không có quyền ghi nhận kiểm kê cho phạm vi này.",
        403,
        "FORBIDDEN"
      );
    }

    // Gộp các dòng chỉ đổi `result` theo từng giá trị để cập nhật theo lô nhanh
    const simpleByResult = new Map<string, string[]>();
    const detailedItems: typeof input.items = [];

    for (const item of input.items) {
      const hasDetails =
        item.countedQty !== undefined ||
        item.countedBrokenQty !== undefined ||
        item.misplacedLocationId !== undefined ||
        item.note !== undefined;
      if (!hasDetails) {
        const list = simpleByResult.get(item.result) ?? [];
        list.push(item.recordId);
        simpleByResult.set(item.result, list);
      } else {
        detailedItems.push(item);
      }
    }

    for (const [resultVal, ids] of simpleByResult.entries()) {
      for (let i = 0; i < ids.length; i += 200) {
        await tx.inventoryRecord.updateMany({
          where: {
            id: { in: ids.slice(i, i + 200) },
            sessionId: session.id,
            organizationId: user.organizationId,
          },
          data: {
            result: resultVal as
              | "OK"
              | "MISSING"
              | "FAULTY"
              | "MISPLACED"
              | "EXTRA"
              | "UNCOUNTED",
          },
        });
      }
    }

    for (const item of detailedItems) {
      await tx.inventoryRecord.updateMany({
        where: {
          id: item.recordId,
          sessionId: session.id,
          organizationId: user.organizationId,
        },
        data: {
          result: item.result,
          ...(item.countedQty !== undefined ? { countedQty: item.countedQty } : {}),
          ...(item.countedBrokenQty !== undefined
            ? { countedBrokenQty: item.countedBrokenQty }
            : {}),
          ...(item.misplacedLocationId !== undefined
            ? { misplacedLocationId: item.misplacedLocationId }
            : {}),
          ...(item.note !== undefined ? { note: item.note } : {}),
        },
      });
    }

    return { savedCount: input.items.length };
  }, { maxWait: 5000, timeout: 15000 });
}

export async function submitInventorySession(
  user: AuthUserContext,
  rawInput: { sessionId: string }
) {
  const { sessionId } = sessionIdInputSchema.parse(rawInput);

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const session = await tx.inventorySession.findFirst({
      where: { id: sessionId, organizationId: user.organizationId },
      include: { location: { select: { id: true, code: true, path: true } } },
    });
    if (!session) {
      throw new InventoryServiceError(
        "Không tìm thấy đợt kiểm kê.",
        404,
        "SESSION_NOT_FOUND"
      );
    }
    if (session.status !== INVENTORY_SESSION_STATUS.OPEN) {
      throw new InventoryServiceError(
        "Chỉ đợt kiểm kê đang OPEN mới có thể gửi lên.",
        400,
        "INVALID_SESSION_STATUS"
      );
    }

    const [canPerform, canManage] = await Promise.all([
      can(user, "inventory.perform", session.locationId, scopeStore),
      can(user, "inventory.manage", session.locationId, scopeStore),
    ]);
    if (!canPerform && !canManage) {
      throw new InventoryServiceError(
        "Bạn không có quyền gửi kết quả kiểm kê.",
        403,
        "FORBIDDEN"
      );
    }

    const updated = await tx.inventorySession.update({
      where: { id: session.id },
      data: {
        status: INVENTORY_SESSION_STATUS.SUBMITTED,
        submittedById: user.id,
        submittedAt: new Date(),
      },
    });

    await notifyUsersInLocationScope(tx, {
      organizationId: user.organizationId,
      locationPath: session.location.path,
      permissionCode: "inventory.manage",
      type: "INVENTORY_SUBMITTED",
      dedupeKey: `inventory-submitted:${session.id}`,
      payload: {
        sessionId: session.id,
        locationId: session.location.id,
        locationCode: session.location.code,
      },
      excludeUserId: user.id,
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "SUBMIT_INVENTORY_SESSION",
        entityType: "INVENTORY_SESSION",
        entityId: session.id,
      },
      tx
    );

    return updated;
  }, { maxWait: 5000, timeout: 15000 });
}

/**
 * Áp dụng kết quả kiểm kê vào dữ liệu tài sản/số lượng trong MỘT transaction có khóa theo vị trí.
 * Không bao giờ tự áp dụng; yêu cầu quyền `inventory.manage`.
 */
export async function applyInventorySession(
  user: AuthUserContext,
  rawInput: { sessionId: string }
) {
  const { sessionId } = sessionIdInputSchema.parse(rawInput);

  return prisma.$transaction(
    async (tx) => {
      const scopeStore = createPrismaScopeStore(tx);
      const session = await tx.inventorySession.findFirst({
        where: { id: sessionId, organizationId: user.organizationId },
        include: { records: true },
      });
      if (!session) {
        throw new InventoryServiceError(
          "Không tìm thấy đợt kiểm kê.",
          404,
          "SESSION_NOT_FOUND"
        );
      }

      const allowed = await can(
        user,
        "inventory.manage",
        session.locationId,
        scopeStore
      );
      if (!allowed) {
        throw new InventoryServiceError(
          "Bạn không có quyền áp dụng kết quả kiểm kê.",
          403,
          "FORBIDDEN"
        );
      }

      if (
        session.status !== INVENTORY_SESSION_STATUS.SUBMITTED &&
        session.status !== INVENTORY_SESSION_STATUS.OPEN
      ) {
        throw new InventoryServiceError(
          "Đợt kiểm kê đã được áp dụng hoặc đã hủy.",
          400,
          "INVALID_SESSION_STATUS"
        );
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inv:${session.locationId}`}))`;

      const missingAssetIds: string[] = [];
      const faultyAssetIds: string[] = [];
      const movementsToInsert: Array<{
        organizationId: string;
        assetId: string;
        categoryId: string;
        fromLocationId: string;
        toLocationId: string;
        movementType: string;
        performedById: string;
        reason: string;
      }> = [];

      for (const rec of session.records) {
        if (rec.assetId) {
          if (rec.result === INVENTORY_RECORD_RESULT.MISSING) {
            missingAssetIds.push(rec.assetId);
            movementsToInsert.push({
              organizationId: user.organizationId,
              assetId: rec.assetId,
              categoryId: rec.categoryId,
              fromLocationId: rec.locationId,
              toLocationId: rec.locationId,
              movementType: MOVEMENT_TYPE.INVENTORY_MISSING,
              performedById: user.id,
              reason: rec.note || "Kiểm kê ghi nhận thiếu thiết bị",
            });
          } else if (rec.result === INVENTORY_RECORD_RESULT.FAULTY) {
            faultyAssetIds.push(rec.assetId);
            movementsToInsert.push({
              organizationId: user.organizationId,
              assetId: rec.assetId,
              categoryId: rec.categoryId,
              fromLocationId: rec.locationId,
              toLocationId: rec.locationId,
              movementType: MOVEMENT_TYPE.INVENTORY_FAULTY,
              performedById: user.id,
              reason: rec.note || "Kiểm kê ghi nhận thiết bị hỏng",
            });
          } else if (rec.result === INVENTORY_RECORD_RESULT.MISPLACED) {
            let targetLocId = rec.locationId;
            if (rec.misplacedLocationId) {
              const dest = await tx.location.findFirst({
                where: {
                  id: rec.misplacedLocationId,
                  organizationId: user.organizationId,
                },
                select: { id: true },
              });
              if (!dest) {
                throw new InventoryServiceError(
                  "Phòng thực tế được chọn cho thiết bị sai vị trí không hợp lệ.",
                  400,
                  "INVALID_MISPLACED_LOCATION"
                );
              }
              targetLocId = dest.id;
              await tx.asset.update({
                where: { id: rec.assetId },
                data: { locationId: dest.id },
              });
            }
            movementsToInsert.push({
              organizationId: user.organizationId,
              assetId: rec.assetId,
              categoryId: rec.categoryId,
              fromLocationId: rec.locationId,
              toLocationId: targetLocId,
              movementType: MOVEMENT_TYPE.INVENTORY_MISPLACED,
              performedById: user.id,
              reason: rec.note || "Kiểm kê ghi nhận sai vị trí",
            });
          }
          // OK giữ nguyên trạng thái hiện tại (không tự sửa FAULTY -> ACTIVE); EXTRA chỉ ghi nhận trong bảng kiểm kê
        } else {
          // BULK: cập nhật quantity & broken_quantity nếu có số đếm, và đánh dấu is_estimated = false
          if (rec.countedQty !== null) {
            const nextQty = rec.countedQty;
            const nextBroken = Math.min(
              nextQty,
              Math.max(0, rec.countedBrokenQty ?? rec.expectedBrokenQty ?? 0)
            );
            await tx.assetStock.updateMany({
              where: {
                organizationId: user.organizationId,
                locationId: rec.locationId,
                categoryId: rec.categoryId,
              },
              data: {
                quantity: nextQty,
                brokenQuantity: nextBroken,
                isEstimated: false,
              },
            });
          }
        }
      }

      if (missingAssetIds.length > 0) {
        await tx.asset.updateMany({
          where: {
            organizationId: user.organizationId,
            id: { in: missingAssetIds },
          },
          data: { status: ASSET_STATUS.LOST },
        });
      }

      if (faultyAssetIds.length > 0) {
        await tx.asset.updateMany({
          where: {
            organizationId: user.organizationId,
            id: { in: faultyAssetIds },
          },
          data: { status: ASSET_STATUS.FAULTY },
        });
      }

      for (let i = 0; i < movementsToInsert.length; i += 500) {
        await tx.assetMovement.createMany({
          data: movementsToInsert.slice(i, i + 500),
        });
      }

      const applied = await tx.inventorySession.update({
        where: { id: session.id },
        data: {
          status: INVENTORY_SESSION_STATUS.APPLIED,
          appliedById: user.id,
          appliedAt: new Date(),
        },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "APPLY_INVENTORY_SESSION",
          entityType: "INVENTORY_SESSION",
          entityId: session.id,
          beforeData: { status: session.status },
          afterData: {
            status: INVENTORY_SESSION_STATUS.APPLIED,
            missingCount: missingAssetIds.length,
            faultyCount: faultyAssetIds.length,
            movementCount: movementsToInsert.length,
          },
        },
        tx
      );

      return applied;
    },
    { maxWait: 5000, timeout: 25000 }
  );
}

export async function cancelInventorySession(
  user: AuthUserContext,
  rawInput: { sessionId: string }
) {
  const { sessionId } = sessionIdInputSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const session = await tx.inventorySession.findFirst({
      where: { id: sessionId, organizationId: user.organizationId },
    });
    if (!session) {
      throw new InventoryServiceError(
        "Không tìm thấy đợt kiểm kê.",
        404,
        "SESSION_NOT_FOUND"
      );
    }
    const allowed = await can(
      user,
      "inventory.manage",
      session.locationId,
      scopeStore
    );
    if (!allowed) {
      throw new InventoryServiceError(
        "Bạn không có quyền hủy đợt kiểm kê.",
        403,
        "FORBIDDEN"
      );
    }
    if (
      session.status === INVENTORY_SESSION_STATUS.APPLIED ||
      session.status === INVENTORY_SESSION_STATUS.CANCELLED
    ) {
      throw new InventoryServiceError(
        "Không thể hủy đợt kiểm kê đã áp dụng hoặc đã hủy.",
        400,
        "INVALID_SESSION_STATUS"
      );
    }

    const cancelled = await tx.inventorySession.update({
      where: { id: session.id },
      data: {
        status: INVENTORY_SESSION_STATUS.CANCELLED,
        cancelledAt: new Date(),
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CANCEL_INVENTORY_SESSION",
        entityType: "INVENTORY_SESSION",
        entityId: session.id,
      },
      tx
    );
    return cancelled;
  }, { maxWait: 5000, timeout: 15000 });
}

export async function findOpenInventorySessionForLocation(
  organizationId: string,
  locationId: string
): Promise<{ id: string } | null> {
  const loc = await prisma.location.findFirst({
    where: { id: locationId, organizationId },
    select: { path: true },
  });
  if (!loc) return null;

  const openSessions = await prisma.inventorySession.findMany({
    where: {
      organizationId,
      status: INVENTORY_SESSION_STATUS.OPEN,
    },
    select: {
      id: true,
      location: { select: { path: true } },
    },
  });

  const matching = openSessions.find((s) =>
    loc.path.startsWith(s.location.path)
  );
  return matching ? { id: matching.id } : null;
}
