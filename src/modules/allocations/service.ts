import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { DateTime } from "luxon";
import { recordAuditLog } from "@/lib/audit";
import {
  ALLOCATION_STATUS,
  ASSET_STATUS,
  ENTITY_TYPE,
  ROOM_REQUEST_STATUS,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedLocationFilter,
  type AuthUserContext,
} from "@/modules/auth/service";
import { submitFaultReport } from "@/modules/maintenance/service";
import { notifyUsersInLocationScope } from "@/modules/notifications/service";
import {
  cancelAllocationSchema,
  createAllocationSchema,
  createRoomRequestSchema,
  decideRoomRequestSchema,
  returnBorrowedAssetSchema,
  suggestRoomsCriteriaSchema,
  updateRoomCapacitySchema,
  upsertAllocationPurposeSchema,
  upsertClassPeriodSchema,
  upsertPartySchema,
  type CreateAllocationInput,
  type CreateRoomRequestInput,
  type DecideRoomRequestInput,
  type ReturnBorrowedAssetInput,
  type SuggestRoomsCriteria,
  type UpdateRoomCapacityInput,
  type UpsertAllocationPurposeInput,
  type UpsertClassPeriodInput,
  type UpsertPartyInput,
} from "./schema";

export const APP_TIMEZONE = "Asia/Ho_Chi_Minh";

export class AllocationServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "ALLOCATION_ERROR") {
    super(message);
    this.name = "AllocationServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface OccurrenceSlot {
  startsAt: Date;
  endsAt: Date;
  localDateLabel: string;
}

/**
 * Sinh danh sách các buổi lặp theo tuần trong múi giờ `Asia/Ho_Chi_Minh` bằng Luxon,
 * rồi chuyển về đối tượng Date (UTC) để lưu Postgres `timestamptz`.
 * Tuyệt đối không cộng/trừ 7 giờ thủ công.
 */
export function expandWeeklyOccurrences(params: {
  dayOfWeek: number; // 1 = Thứ 2 .. 7 = Chủ nhật (Luxon weekday)
  startDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  weekCount: number;
}): OccurrenceSlot[] {
  const baseDate = DateTime.fromISO(params.startDate, { zone: APP_TIMEZONE });
  if (!baseDate.isValid) {
    throw new AllocationServiceError("Ngày bắt đầu không hợp lệ.", 400);
  }

  const [sh, sm] = params.startTime.split(":").map(Number);
  const [eh, em] = params.endTime.split(":").map(Number);

  // Tìm ngày đầu tiên >= startDate có weekday === dayOfWeek
  const deltaDays = (params.dayOfWeek - baseDate.weekday + 7) % 7;
  const firstDay = baseDate.plus({ days: deltaDays });

  const slots: OccurrenceSlot[] = [];
  for (let w = 0; w < params.weekCount; w += 1) {
    const day = firstDay.plus({ weeks: w });
    const startDt = day.set({ hour: sh, minute: sm, second: 0, millisecond: 0 });
    const endDt = day.set({ hour: eh, minute: em, second: 0, millisecond: 0 });
    slots.push({
      startsAt: startDt.toJSDate(),
      endsAt: endDt.toJSDate(),
      localDateLabel: day.toFormat("dd/MM/yyyy"),
    });
  }

  return slots;
}

function formatConflictDate(d: Date): string {
  return DateTime.fromJSDate(d, { zone: APP_TIMEZONE }).toFormat(
    "dd/MM/yyyy HH:mm"
  );
}

function isExcludeConstraintError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    const msg = error instanceof Error ? error.message : "";
    return msg.includes("23P01") || msg.includes("no_overlap_excl");
  }
  const metaCode = (error.meta as { code?: string } | undefined)?.code;
  return (
    metaCode === "23P01" ||
    error.message.includes("23P01") ||
    error.message.includes("no_overlap_excl")
  );
}

export async function createAllocationOrSeries(
  user: AuthUserContext,
  rawInput: CreateAllocationInput
) {
  const input = createAllocationSchema.parse(rawInput);

  const slots: OccurrenceSlot[] = input.recurrence
    ? expandWeeklyOccurrences(input.recurrence)
    : (() => {
        const s = new Date(input.startsAt!);
        const e = new Date(input.endsAt!);
        if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) {
          throw new AllocationServiceError(
            "Khoảng thời gian bắt đầu/kết thúc không hợp lệ.",
            400
          );
        }
        return [
          {
            startsAt: s,
            endsAt: e,
            localDateLabel: DateTime.fromJSDate(s, { zone: APP_TIMEZONE }).toFormat(
              "dd/MM/yyyy"
            ),
          },
        ];
      })();

  if (slots.length > 60) {
    throw new AllocationServiceError("Tối đa 60 buổi mỗi lần tạo.", 400);
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const scopeStore = createPrismaScopeStore(tx);
        const allowed = await can(
          user,
          "allocation.manage",
          input.locationId,
          scopeStore
        );
        if (!allowed) {
          throw new AllocationServiceError(
            "Bạn không có quyền phân phòng cho vị trí này.",
            403,
            "FORBIDDEN"
          );
        }

        const location = await tx.location.findFirst({
          where: { id: input.locationId, organizationId: user.organizationId },
          select: { id: true, code: true, name: true, status: true },
        });
        if (!location) {
          throw new AllocationServiceError(
            "Không tìm thấy phòng.",
            404,
            "LOCATION_NOT_FOUND"
          );
        }

        const blockingStatuses = await tx.systemStatus.findMany({
          where: {
            organizationId: user.organizationId,
            entityType: ENTITY_TYPE.LOCATION,
            OR: [{ blocksAllocation: true }, { hidesFromScope: true }],
          },
          select: { code: true },
        });
        if (blockingStatuses.some((s) => s.code === location.status)) {
          throw new AllocationServiceError(
            `Phòng ${location.code} đang ở trạng thái "${location.status}" nên không thể phân phòng.`,
            400,
            "LOCATION_BLOCKED"
          );
        }

        const [party, purpose] = await Promise.all([
          tx.party.findFirst({
            where: {
              id: input.partyId,
              organizationId: user.organizationId,
              isActive: true,
            },
            select: { id: true, name: true },
          }),
          tx.allocationPurpose.findFirst({
            where: {
              id: input.purposeId,
              organizationId: user.organizationId,
              isActive: true,
            },
            select: { id: true, name: true },
          }),
        ]);
        if (!party || !purpose) {
          throw new AllocationServiceError(
            "Đơn vị sử dụng hoặc mục đích không hợp lệ.",
            400
          );
        }

        const uniqueAssetIds = Array.from(new Set(input.portableAssetIds));
        if (uniqueAssetIds.length > 0) {
          const validAssets = await tx.asset.count({
            where: {
              organizationId: user.organizationId,
              id: { in: uniqueAssetIds },
              status: ASSET_STATUS.ACTIVE,
              category: { isPortable: true },
            },
          });
          if (validAssets !== uniqueAssetIds.length) {
            throw new AllocationServiceError(
              "Một hoặc nhiều thiết bị mượn kèm không phải thiết bị di động đang hoạt động.",
              400,
              "INVALID_PORTABLE_ASSETS"
            );
          }
        }

        // Kiểm tra trùng bằng 1 truy vấn trong toàn khoảng thời gian của các buổi
        const minStart = slots.reduce(
          (min, s) => (s.startsAt < min ? s.startsAt : min),
          slots[0].startsAt
        );
        const maxEnd = slots.reduce(
          (max, s) => (s.endsAt > max ? s.endsAt : max),
          slots[0].endsAt
        );
        const existingInWindow = await tx.roomAllocation.findMany({
          where: {
            locationId: location.id,
            status: ALLOCATION_STATUS.CONFIRMED,
            startsAt: { lt: maxEnd },
            endsAt: { gt: minStart },
          },
          include: { party: { select: { name: true } } },
        });

        const conflicts: Array<{
          localDateLabel: string;
          conflictTitle: string;
          conflictParty: string;
        }> = [];
        const validSlots: OccurrenceSlot[] = [];

        for (const slot of slots) {
          const existingOverlap = existingInWindow.find(
            (ex) => ex.startsAt < slot.endsAt && ex.endsAt > slot.startsAt
          );
          if (existingOverlap) {
            conflicts.push({
              localDateLabel: slot.localDateLabel,
              conflictTitle: existingOverlap.title,
              conflictParty: existingOverlap.party.name,
            });
          } else {
            validSlots.push(slot);
          }
        }

        if (input.previewOnly) {
          return {
            preview: true,
            totalSlots: slots.length,
            validCount: validSlots.length,
            conflicts,
            createdCount: 0,
            seriesId: null,
          };
        }

        if (conflicts.length > 0 && !input.skipConflicts) {
          const first = conflicts[0];
          throw new AllocationServiceError(
            `Phòng ${location.code}, buổi ngày ${first.localDateLabel} bị trùng lịch với "${first.conflictParty}" (${first.conflictTitle}).`,
            409,
            "ALLOCATION_CONFLICT"
          );
        }

        if (validSlots.length === 0) {
          throw new AllocationServiceError(
            "Tất cả các buổi đều bị trùng lịch.",
            409,
            "ALL_SLOTS_CONFLICT"
          );
        }

        let seriesId: string | null = null;
        if (input.recurrence) {
          const series = await tx.allocationSeries.create({
            data: {
              organizationId: user.organizationId,
              locationId: location.id,
              partyId: party.id,
              purposeId: purpose.id,
              title: input.title,
              headcount: input.headcount ?? null,
              dayOfWeek: input.recurrence.dayOfWeek,
              startTime: input.recurrence.startTime,
              endTime: input.recurrence.endTime,
              startDate: input.recurrence.startDate,
              weekCount: input.recurrence.weekCount,
              timezone: APP_TIMEZONE,
              createdById: user.id,
            },
          });
          seriesId = series.id;
        }

        const preparedAllocations = validSlots.map((slot) => ({
          id: `alloc_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
          organizationId: user.organizationId,
          locationId: location.id,
          partyId: party.id,
          purposeId: purpose.id,
          title: input.title,
          headcount: input.headcount ?? null,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          status: ALLOCATION_STATUS.CONFIRMED,
          seriesId,
          createdById: user.id,
          note: input.note ?? null,
        }));

        await tx.roomAllocation.createMany({ data: preparedAllocations });

        if (uniqueAssetIds.length > 0) {
          const assetRows = preparedAllocations.flatMap((alloc) =>
            uniqueAssetIds.map((assetId) => ({
              organizationId: user.organizationId,
              allocationId: alloc.id,
              assetId,
              startsAt: alloc.startsAt,
              endsAt: alloc.endsAt,
              status: "BORROWED" as const,
            }))
          );
          for (let i = 0; i < assetRows.length; i += 500) {
            await tx.allocationAsset.createMany({
              data: assetRows.slice(i, i + 500),
            });
          }
        }

        const createdAllocations = preparedAllocations;

        await recordAuditLog(
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "CREATE_ROOM_ALLOCATION",
            entityType: "ROOM_ALLOCATION",
            entityId: createdAllocations[0].id,
            afterData: {
              locationId: location.id,
              locationCode: location.code,
              partyName: party.name,
              createdCount: createdAllocations.length,
              skippedCount: conflicts.length,
              seriesId,
            },
          },
          tx
        );

        return {
          preview: false,
          totalSlots: slots.length,
          validCount: validSlots.length,
          conflicts,
          createdCount: createdAllocations.length,
          seriesId,
          allocationIds: createdAllocations.map((a) => a.id),
        };
      },
      { maxWait: 5000, timeout: 25000 }
    );
  } catch (error) {
    if (error instanceof AllocationServiceError) throw error;
    if (isExcludeConstraintError(error)) {
      throw new AllocationServiceError(
        "Phòng hoặc thiết bị mượn kèm đã có lịch trùng trong khoảng thời gian này (chặn bởi ràng buộc cơ sở dữ liệu).",
        409,
        "EXCLUDE_CONFLICT"
      );
    }
    throw error;
  }
}

export async function cancelAllocationOrSeries(
  user: AuthUserContext,
  rawInput: { allocationId?: string; seriesId?: string }
) {
  const input = cancelAllocationSchema.parse(rawInput);
  if (!input.allocationId && !input.seriesId) {
    throw new AllocationServiceError("Thiếu mã phân phòng hoặc mã chuỗi.");
  }

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);

    if (input.allocationId) {
      const alloc = await tx.roomAllocation.findFirst({
        where: { id: input.allocationId, organizationId: user.organizationId },
      });
      if (!alloc) {
        throw new AllocationServiceError("Không tìm thấy lịch phân phòng.", 404);
      }
      const allowed = await can(
        user,
        "allocation.manage",
        alloc.locationId,
        scopeStore
      );
      if (!allowed) {
        throw new AllocationServiceError(
          "Bạn không có quyền hủy lịch phân phòng này.",
          403
        );
      }

      await tx.roomAllocation.update({
        where: { id: alloc.id },
        data: { status: ALLOCATION_STATUS.CANCELLED },
      });
      await tx.allocationAsset.updateMany({
        where: { allocationId: alloc.id, status: "BORROWED" },
        data: { status: "RETURNED", returnedAt: new Date() },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CANCEL_ROOM_ALLOCATION",
          entityType: "ROOM_ALLOCATION",
          entityId: alloc.id,
        },
        tx
      );
      return { cancelledCount: 1 };
    }

    const series = await tx.allocationSeries.findFirst({
      where: { id: input.seriesId!, organizationId: user.organizationId },
    });
    if (!series) {
      throw new AllocationServiceError("Không tìm thấy chuỗi lịch lặp.", 404);
    }
    const allowed = await can(
      user,
      "allocation.manage",
      series.locationId,
      scopeStore
    );
    if (!allowed) {
      throw new AllocationServiceError(
        "Bạn không có quyền hủy chuỗi lịch này.",
        403
      );
    }

    const res = await tx.roomAllocation.updateMany({
      where: {
        seriesId: series.id,
        organizationId: user.organizationId,
        status: ALLOCATION_STATUS.CONFIRMED,
      },
      data: { status: ALLOCATION_STATUS.CANCELLED },
    });

    await tx.allocationAsset.updateMany({
      where: {
        allocation: { seriesId: series.id },
        status: "BORROWED",
      },
      data: { status: "RETURNED", returnedAt: new Date() },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CANCEL_ALLOCATION_SERIES",
        entityType: "ALLOCATION_SERIES",
        entityId: series.id,
        afterData: { cancelledCount: res.count },
      },
      tx
    );
    return { cancelledCount: res.count };
  });
}

export interface RoomSuggestionItem {
  locationId: string;
  code: string;
  name: string;
  capacity: number | null;
  score: number;
  reasons: string[];
  capacityWarning: string | null;
}

/**
 * Thuật toán gợi ý phòng độc lập (không phụ thuộc UI), dùng chung cho màn hình phân phòng và trợ lý chat.
 * Loại bỏ phòng bận trong khung giờ, phòng bị khóa/ẩn, và phòng không đủ thiết bị ACTIVE yêu cầu.
 */
export async function suggestRooms(
  user: AuthUserContext,
  rawCriteria: SuggestRoomsCriteria
): Promise<RoomSuggestionItem[]> {
  const criteria = suggestRoomsCriteriaSchema.parse(rawCriteria);
  const startsAt = new Date(criteria.startsAt);
  const endsAt = new Date(criteria.endsAt);
  if (
    Number.isNaN(startsAt.getTime()) ||
    Number.isNaN(endsAt.getTime()) ||
    endsAt <= startsAt
  ) {
    throw new AllocationServiceError("Khung thời gian gợi ý không hợp lệ.", 400);
  }

  const locationFilter = await scopedLocationFilter(user);
  const blockingStatuses = await prisma.systemStatus.findMany({
    where: {
      organizationId: user.organizationId,
      entityType: ENTITY_TYPE.LOCATION,
      OR: [{ blocksAllocation: true }, { hidesFromScope: true }],
    },
    select: { code: true },
  });
  const blockedCodes = blockingStatuses.map((s) => s.code);

  const rooms = await prisma.location.findMany({
    where: {
      organizationId: user.organizationId,
      AND: [locationFilter],
      locationType: { code: "ROOM" },
      ...(blockedCodes.length > 0 ? { status: { notIn: blockedCodes } } : {}),
      ...(criteria.roomTypeId ? { roomTypeId: criteria.roomTypeId } : {}),
    },
    select: {
      id: true,
      code: true,
      name: true,
      path: true,
      parentId: true,
      capacity: true,
    },
  });

  if (rooms.length === 0) return [];
  const roomIds = rooms.map((r) => r.id);

  // Loại phòng đang bận
  const busyAllocs = await prisma.roomAllocation.findMany({
    where: {
      organizationId: user.organizationId,
      locationId: { in: roomIds },
      status: ALLOCATION_STATUS.CONFIRMED,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
    select: { locationId: true },
  });
  const busySet = new Set(busyAllocs.map((b) => b.locationId));

  // Đếm tài sản ACTIVE theo phòng và loại
  const activeAssets = await prisma.asset.groupBy({
    by: ["locationId", "categoryId"],
    where: {
      organizationId: user.organizationId,
      locationId: { in: roomIds },
      status: ASSET_STATUS.ACTIVE,
    },
    _count: { _all: true },
  });
  const activeCountMap = new Map<string, number>();
  for (const row of activeAssets) {
    activeCountMap.set(`${row.locationId}:${row.categoryId}`, row._count._all);
  }

  const suggestions: RoomSuggestionItem[] = [];

  for (const room of rooms) {
    if (busySet.has(room.id)) continue;

    if (
      criteria.headcount &&
      room.capacity !== null &&
      room.capacity < criteria.headcount
    ) {
      continue;
    }

    let missingEquipment = false;
    for (const reqCat of criteria.requiredCategories) {
      const available =
        activeCountMap.get(`${room.id}:${reqCat.categoryId}`) ?? 0;
      if (available < reqCat.minActiveCount) {
        missingEquipment = true;
        break;
      }
    }
    if (missingEquipment) continue;

    let score = 100;
    const reasons: string[] = [];
    let capacityWarning: string | null = null;

    if (room.capacity === null) {
      capacityWarning = "Chưa có sức chứa";
      score -= 15;
    } else if (criteria.headcount) {
      const excess = room.capacity - criteria.headcount;
      score -= Math.min(40, Math.floor(excess / 2));
      reasons.push(`Sức chứa ${room.capacity} (dư ${excess})`);
    } else {
      reasons.push(`Sức chứa ${room.capacity}`);
    }

    if (criteria.preferredFloorId && room.parentId === criteria.preferredFloorId) {
      score += 20;
      reasons.push("Đúng tầng ưu tiên");
    }
    if (
      criteria.preferredBuildingId &&
      room.path.includes(`/${criteria.preferredBuildingId}/`)
    ) {
      score += 10;
      reasons.push("Cùng tòa nhà ưu tiên");
    }
    if (criteria.requiredCategories.length > 0) {
      reasons.push("Đủ thiết bị hoạt động");
    }

    suggestions.push({
      locationId: room.id,
      code: room.code,
      name: room.name,
      capacity: room.capacity,
      score,
      reasons,
      capacityWarning,
    });
  }

  return suggestions.sort((a, b) => b.score - a.score);
}

export async function createRoomRequest(
  user: AuthUserContext,
  rawInput: CreateRoomRequestInput
) {
  const input = createRoomRequestSchema.parse(rawInput);
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (
    Number.isNaN(startsAt.getTime()) ||
    Number.isNaN(endsAt.getTime()) ||
    endsAt <= startsAt
  ) {
    throw new AllocationServiceError("Thời gian mượn phòng không hợp lệ.", 400);
  }

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const allowed = await can(
      user,
      "allocation.request",
      input.preferredLocationId ?? null,
      scopeStore
    );
    if (!allowed) {
      throw new AllocationServiceError(
        "Bạn không có quyền gửi đề nghị mượn phòng trong phạm vi này.",
        403
      );
    }

    let preferredPath: string | null = null;
    if (input.preferredLocationId) {
      const loc = await tx.location.findFirst({
        where: {
          id: input.preferredLocationId,
          organizationId: user.organizationId,
        },
        select: { id: true, path: true },
      });
      if (!loc) {
        throw new AllocationServiceError("Phòng mong muốn không tồn tại.", 404);
      }
      preferredPath = loc.path;
    }

    const req = await tx.roomRequest.create({
      data: {
        organizationId: user.organizationId,
        requesterUserId: user.id,
        partyId: input.partyId,
        purposeId: input.purposeId,
        preferredLocationId: input.preferredLocationId ?? null,
        title: input.title,
        headcount: input.headcount ?? null,
        startsAt,
        endsAt,
        requiredCategories: input.requiredCategories as unknown as Prisma.InputJsonValue,
        status: ROOM_REQUEST_STATUS.PENDING,
      },
    });

    if (preferredPath) {
      await notifyUsersInLocationScope(tx, {
        organizationId: user.organizationId,
        locationPath: preferredPath,
        permissionCode: "allocation.approve",
        type: "ALLOCATION_REQUEST_NEW",
        dedupeKey: `alloc-req:${req.id}`,
        payload: { requestId: req.id },
        excludeUserId: user.id,
      });
    }

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "CREATE_ROOM_REQUEST",
        entityType: "ROOM_REQUEST",
        entityId: req.id,
      },
      tx
    );

    return req;
  });
}

export async function decideRoomRequest(
  user: AuthUserContext,
  rawInput: DecideRoomRequestInput
) {
  const input = decideRoomRequestSchema.parse(rawInput);

  try {
    return await prisma.$transaction(async (tx) => {
      const scopeStore = createPrismaScopeStore(tx);
      const req = await tx.roomRequest.findFirst({
        where: { id: input.requestId, organizationId: user.organizationId },
      });
      if (!req) {
        throw new AllocationServiceError("Không tìm thấy đề nghị mượn phòng.", 404);
      }
      if (req.status !== ROOM_REQUEST_STATUS.PENDING) {
        throw new AllocationServiceError(
          "Đề nghị này đã được xử lý trước đó.",
          400
        );
      }

      if (input.decision === ROOM_REQUEST_STATUS.CANCELLED) {
        if (req.requesterUserId !== user.id) {
          throw new AllocationServiceError(
            "Chỉ người gửi mới có thể hủy đề nghị đang chờ duyệt.",
            403
          );
        }
        return tx.roomRequest.update({
          where: { id: req.id },
          data: { status: ROOM_REQUEST_STATUS.CANCELLED },
        });
      }

      const targetLocationId =
        input.targetLocationId ?? req.preferredLocationId ?? "";
      if (input.decision === ROOM_REQUEST_STATUS.APPROVED && !targetLocationId) {
        throw new AllocationServiceError(
          "Vui lòng chọn phòng cụ thể khi duyệt đề nghị.",
          400
        );
      }

      const scopeLocationId = targetLocationId || req.preferredLocationId || null;
      const canApprove = await can(
        user,
        "allocation.approve",
        scopeLocationId,
        scopeStore
      );
      if (!canApprove) {
        throw new AllocationServiceError(
          "Bạn không có quyền duyệt đề nghị mượn phòng cho phạm vi này.",
          403
        );
      }

      if (input.decision === ROOM_REQUEST_STATUS.REJECTED) {
        const rejected = await tx.roomRequest.update({
          where: { id: req.id },
          data: {
            status: ROOM_REQUEST_STATUS.REJECTED,
            decidedById: user.id,
            decisionReason: input.reason ?? null,
            decidedAt: new Date(),
          },
        });
        await tx.notification.deleteMany({ where: { id: "__noop__" } });
        return rejected;
      }

      // APPROVED: tạo phân phòng và kiểm tra xung đột lại ngay trong transaction
      const location = await tx.location.findFirst({
        where: { id: targetLocationId, organizationId: user.organizationId },
        select: { id: true, code: true },
      });
      if (!location) {
        throw new AllocationServiceError("Không tìm thấy phòng được chọn.", 404);
      }

      const overlap = await tx.roomAllocation.findFirst({
        where: {
          locationId: location.id,
          status: ALLOCATION_STATUS.CONFIRMED,
          startsAt: { lt: req.endsAt },
          endsAt: { gt: req.startsAt },
        },
        include: { party: { select: { name: true } } },
      });
      if (overlap) {
        throw new AllocationServiceError(
          `Phòng ${location.code} đã trùng lịch lúc ${formatConflictDate(
            req.startsAt
          )} với "${overlap.party.name}".`,
          409,
          "ALLOCATION_CONFLICT"
        );
      }

      await tx.roomAllocation.create({
        data: {
          organizationId: user.organizationId,
          locationId: location.id,
          partyId: req.partyId,
          purposeId: req.purposeId,
          title: req.title,
          headcount: req.headcount,
          startsAt: req.startsAt,
          endsAt: req.endsAt,
          status: ALLOCATION_STATUS.CONFIRMED,
          requestId: req.id,
          createdById: user.id,
        },
      });

      const approved = await tx.roomRequest.update({
        where: { id: req.id },
        data: {
          status: ROOM_REQUEST_STATUS.APPROVED,
          decidedById: user.id,
          decisionReason: input.reason ?? null,
          decidedAt: new Date(),
        },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "APPROVE_ROOM_REQUEST",
          entityType: "ROOM_REQUEST",
          entityId: req.id,
          afterData: { locationId: location.id },
        },
        tx
      );

      return approved;
    });
  } catch (error) {
    if (error instanceof AllocationServiceError) throw error;
    if (isExcludeConstraintError(error)) {
      throw new AllocationServiceError(
        "Phòng đã bị trùng lịch trong thời gian duyệt.",
        409,
        "EXCLUDE_CONFLICT"
      );
    }
    throw error;
  }
}

export async function returnBorrowedAsset(
  user: AuthUserContext,
  rawInput: ReturnBorrowedAssetInput
) {
  const input = returnBorrowedAssetSchema.parse(rawInput);

  const updated = await prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const borrow = await tx.allocationAsset.findFirst({
      where: {
        id: input.allocationAssetId,
        organizationId: user.organizationId,
      },
      include: {
        allocation: { select: { locationId: true } },
        asset: { select: { id: true, locationId: true } },
      },
    });
    if (!borrow) {
      throw new AllocationServiceError("Không tìm thấy lượt mượn thiết bị.", 404);
    }
    const allowed = await can(
      user,
      "allocation.manage",
      borrow.allocation.locationId,
      scopeStore
    );
    if (!allowed) {
      throw new AllocationServiceError(
        "Bạn không có quyền xác nhận trả thiết bị.",
        403
      );
    }

    return tx.allocationAsset.update({
      where: { id: borrow.id },
      data: {
        status: "RETURNED",
        returnedAt: new Date(),
        returnCondition: input.conditionNote || (input.isDamaged ? "Hỏng khi trả" : "Bình thường"),
      },
      include: { asset: true, allocation: true },
    });
  });

  // Nếu thiết bị bị hỏng khi trả -> tự động lập báo hỏng VERIFIED
  if (input.isDamaged) {
    const fallbackIssue =
      input.issueTypeId ||
      (
        await prisma.issueType.findFirst({
          where: { organizationId: user.organizationId, isActive: true },
          select: { id: true },
        })
      )?.id;

    if (fallbackIssue) {
      await submitFaultReport(
        {
          locationId: updated.asset.locationId,
          issueTypeId: fallbackIssue,
          description:
            input.conditionNote || "Thiết bị hỏng khi trả sau khi mượn phòng",
          assetIds: [updated.assetId],
          bulkItems: [],
          attachmentIds: [],
          source: "WEB",
          honeypot: "",
        },
        { user, deviceHash: `return_${user.id}` }
      );
    }
  }

  return updated;
}

export async function listScopedAllocations(
  user: AuthUserContext,
  options: { fromDate?: string; toDate?: string; locationId?: string } = {}
) {
  const [canRead, canManage, canRequest, locationFilter] = await Promise.all([
    can(user, "allocation.read", options.locationId ?? null),
    can(user, "allocation.manage", options.locationId ?? null),
    can(user, "allocation.request", options.locationId ?? null),
    scopedLocationFilter(user),
  ]);

  if (!canRead && !canManage && !canRequest) {
    return {
      allocations: [],
      rooms: [],
      canManage: false,
      canRequest: false,
    };
  }

  const start = options.fromDate
    ? DateTime.fromISO(options.fromDate, { zone: APP_TIMEZONE }).startOf("day").toJSDate()
    : DateTime.now().setZone(APP_TIMEZONE).startOf("week").toJSDate();
  const end = options.toDate
    ? DateTime.fromISO(options.toDate, { zone: APP_TIMEZONE }).endOf("day").toJSDate()
    : DateTime.fromJSDate(start, { zone: APP_TIMEZONE }).plus({ days: 7 }).toJSDate();

  const [rooms, allocations] = await Promise.all([
    prisma.location.findMany({
      where: {
        organizationId: user.organizationId,
        AND: [locationFilter],
        locationType: { code: "ROOM" },
      },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, capacity: true, parentId: true },
    }),
    prisma.roomAllocation.findMany({
      where: {
        organizationId: user.organizationId,
        location: locationFilter,
        status: ALLOCATION_STATUS.CONFIRMED,
        startsAt: { lt: end },
        endsAt: { gt: start },
        ...(options.locationId ? { locationId: options.locationId } : {}),
      },
      orderBy: { startsAt: "asc" },
      include: {
        location: { select: { id: true, code: true, name: true } },
        party: { select: { id: true, code: true, name: true } },
        purpose: { select: { id: true, name: true } },
        assets: {
          include: {
            asset: { select: { id: true, assetCode: true, name: true } },
          },
        },
      },
    }),
  ]);

  return { allocations, rooms, canManage, canRequest };
}

export async function getCurrentRoomUsage(
  organizationId: string,
  locationId: string,
  now = new Date()
) {
  return prisma.roomAllocation.findFirst({
    where: {
      organizationId,
      locationId,
      status: ALLOCATION_STATUS.CONFIRMED,
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    include: {
      party: { select: { name: true } },
    },
  });
}

export async function upsertParty(
  user: AuthUserContext,
  rawInput: UpsertPartyInput
) {
  const input = upsertPartySchema.parse(rawInput);
  const allowed = await can(user, "party.manage", null);
  if (!allowed) {
    throw new AllocationServiceError(
      "Bạn không có quyền quản lý đơn vị sử dụng.",
      403
    );
  }
  if (!input.id) {
    return prisma.party.create({
      data: {
        organizationId: user.organizationId,
        partyTypeId: input.partyTypeId,
        code: input.code,
        name: input.name,
        headcount: input.headcount ?? null,
        isActive: input.isActive,
      },
    });
  }
  return prisma.party.updateMany({
    where: { id: input.id, organizationId: user.organizationId },
    data: {
      partyTypeId: input.partyTypeId,
      code: input.code,
      name: input.name,
      headcount: input.headcount ?? null,
      isActive: input.isActive,
    },
  });
}

export async function upsertClassPeriod(
  user: AuthUserContext,
  rawInput: UpsertClassPeriodInput
) {
  const input = upsertClassPeriodSchema.parse(rawInput);
  const allowed = await can(user, "catalog.manage", null);
  if (!allowed) {
    throw new AllocationServiceError("Bạn không có quyền cấu hình tiết học.", 403);
  }
  return prisma.classPeriod.upsert({
    where: {
      organizationId_periodNumber: {
        organizationId: user.organizationId,
        periodNumber: input.periodNumber,
      },
    },
    create: {
      organizationId: user.organizationId,
      periodNumber: input.periodNumber,
      name: input.name,
      startTime: input.startTime,
      endTime: input.endTime,
      isActive: input.isActive,
    },
    update: {
      name: input.name,
      startTime: input.startTime,
      endTime: input.endTime,
      isActive: input.isActive,
    },
  });
}

export async function upsertAllocationPurpose(
  user: AuthUserContext,
  rawInput: UpsertAllocationPurposeInput
) {
  const input = upsertAllocationPurposeSchema.parse(rawInput);
  const allowed = await can(user, "catalog.manage", null);
  if (!allowed) {
    throw new AllocationServiceError(
      "Bạn không có quyền cấu hình mục đích sử dụng.",
      403
    );
  }
  return prisma.allocationPurpose.upsert({
    where: {
      organizationId_code: {
        organizationId: user.organizationId,
        code: input.code,
      },
    },
    create: {
      organizationId: user.organizationId,
      code: input.code,
      name: input.name,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
    },
    update: {
      name: input.name,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
    },
  });
}

export async function updateRoomCapacity(
  user: AuthUserContext,
  rawInput: UpdateRoomCapacityInput
) {
  const input = updateRoomCapacitySchema.parse(rawInput);
  const allowed = await can(user, "location.manage", input.locationId);
  if (!allowed) {
    throw new AllocationServiceError(
      "Bạn không có quyền cập nhật sức chứa phòng này.",
      403
    );
  }
  return prisma.location.updateMany({
    where: { id: input.locationId, organizationId: user.organizationId },
    data: { capacity: input.capacity },
  });
}
