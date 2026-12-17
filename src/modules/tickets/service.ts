import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import {
  ASSET_STATUS,
  FAULT_STATUS,
  MOVEMENT_TYPE,
  TICKET_STATUS,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedLocationFilter,
  type AuthUserContext,
} from "@/modules/auth/service";
import {
  createOrMergeNotification,
  notifyUsersInLocationScope,
} from "@/modules/notifications/service";
import {
  addTicketCommentSchema,
  addTicketCostSchema,
  assignTicketSchema,
  createTicketSchema,
  transitionTicketStatusSchema,
  updateSlaPolicySchema,
  upsertSupplierSchema,
  type AddTicketCommentInput,
  type AddTicketCostInput,
  type AssignTicketInput,
  type CreateTicketInput,
  type TransitionTicketStatusInput,
  type UpdateSlaPolicyInput,
  type UpsertSupplierInput,
} from "./schema";

export class TicketServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "TICKET_ERROR") {
    super(message);
    this.name = "TicketServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Bảng chuyển trạng thái hợp lệ duy nhất của phiếu sửa chữa.
 */
export const TICKET_TRANSITIONS: Record<string, readonly string[]> = {
  [TICKET_STATUS.NEW]: [TICKET_STATUS.ASSIGNED, TICKET_STATUS.CANCELLED],
  [TICKET_STATUS.ASSIGNED]: [TICKET_STATUS.IN_PROGRESS, TICKET_STATUS.CANCELLED],
  [TICKET_STATUS.IN_PROGRESS]: [
    TICKET_STATUS.WAITING_PARTS,
    TICKET_STATUS.DONE,
    TICKET_STATUS.CANCELLED,
  ],
  [TICKET_STATUS.WAITING_PARTS]: [
    TICKET_STATUS.IN_PROGRESS,
    TICKET_STATUS.CANCELLED,
  ],
  [TICKET_STATUS.DONE]: [TICKET_STATUS.ACCEPTED, TICKET_STATUS.IN_PROGRESS],
  [TICKET_STATUS.ACCEPTED]: [],
  [TICKET_STATUS.CANCELLED]: [],
};

export function isTicketTransitionAllowed(
  fromStatus: string,
  toStatus: string
): boolean {
  const allowed = TICKET_TRANSITIONS[fromStatus] ?? [];
  return allowed.includes(toStatus);
}

/**
 * Sinh mã phiếu PS-{năm}-{số thứ tự} nguyên tử theo tổ chức và năm.
 */
export async function generateTicketCode(
  tx: Prisma.TransactionClient,
  organizationId: string,
  now = new Date()
): Promise<string> {
  const year = now.getUTCFullYear();
  const id = `tc_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const rows = await tx.$queryRaw<Array<{ last_seq: number }>>`
    INSERT INTO "ticket_counters" ("id", "organization_id", "year", "last_seq")
    VALUES (${id}, ${organizationId}, ${year}, 1)
    ON CONFLICT ("organization_id", "year")
    DO UPDATE SET "last_seq" = "ticket_counters"."last_seq" + 1
    RETURNING "last_seq"
  `;
  const seq = Number(rows[0]?.last_seq ?? 1);
  return `PS-${year}-${String(seq).padStart(5, "0")}`;
}

export async function createMaintenanceTicket(
  user: AuthUserContext,
  rawInput: CreateTicketInput
) {
  const input = createTicketSchema.parse(rawInput);
  const now = new Date();

  return prisma.$transaction(
    async (tx) => {
      const scopeStore = createPrismaScopeStore(tx);
      const uniqueFaultIds = Array.from(new Set(input.faultReportIds));

      let targetLocationId = input.locationId ?? "";
      let sourceFaultReportId: string | null = null;
      const assetItemMap = new Map<string, string>(); // assetId -> categoryId
      const bulkItemMap = new Map<string, number>(); // categoryId -> max qty

      if (uniqueFaultIds.length > 0) {
        const reports = await tx.faultReport.findMany({
          where: {
            id: { in: uniqueFaultIds },
            organizationId: user.organizationId,
          },
          include: { items: true },
        });
        if (reports.length !== uniqueFaultIds.length) {
          throw new TicketServiceError(
            "Một hoặc nhiều báo cáo hỏng không tồn tại.",
            404,
            "FAULT_REPORT_NOT_FOUND"
          );
        }

        const locSet = new Set(reports.map((r) => r.locationId));
        if (locSet.size > 1) {
          throw new TicketServiceError(
            "Chỉ có thể gom các báo cáo hỏng trong cùng một phòng vào một phiếu sửa chữa.",
            400,
            "MULTIPLE_LOCATIONS"
          );
        }
        targetLocationId = reports[0].locationId;
        sourceFaultReportId = reports[0].id;

        const linkedTickets = reports
          .map((r) => r.ticketId)
          .filter((tid): tid is string => Boolean(tid));
        if (linkedTickets.length > 0) {
          const openExisting = await tx.maintenanceTicket.findFirst({
            where: {
              id: { in: linkedTickets },
              organizationId: user.organizationId,
              status: { not: TICKET_STATUS.CANCELLED },
            },
            select: { code: true },
          });
          if (openExisting) {
            throw new TicketServiceError(
              `Báo cáo đã được gắn vào phiếu sửa chữa ${openExisting.code}.`,
              409,
              "FAULT_ALREADY_HAS_TICKET"
            );
          }
        }

        for (const rep of reports) {
          for (const item of rep.items) {
            if (item.assetId) {
              assetItemMap.set(item.assetId, item.categoryId);
            } else {
              const prev = bulkItemMap.get(item.categoryId) ?? 0;
              if (item.quantity > prev) {
                bulkItemMap.set(item.categoryId, item.quantity);
              }
            }
          }
        }
      }

      const allowed = await can(
        user,
        "ticket.create",
        targetLocationId,
        scopeStore
      );
      if (!allowed) {
        throw new TicketServiceError(
          "Bạn không có quyền tạo phiếu sửa chữa tại phòng này.",
          403,
          "FORBIDDEN"
        );
      }

      const location = await tx.location.findFirst({
        where: { id: targetLocationId, organizationId: user.organizationId },
        select: { id: true, code: true, path: true },
      });
      if (!location) {
        throw new TicketServiceError(
          "Không tìm thấy phòng/vị trí.",
          404,
          "LOCATION_NOT_FOUND"
        );
      }

      if (input.assetIds.length > 0) {
        const extraAssets = await tx.asset.findMany({
          where: {
            organizationId: user.organizationId,
            locationId: location.id,
            id: { in: input.assetIds },
          },
          select: { id: true, categoryId: true },
        });
        if (extraAssets.length !== new Set(input.assetIds).size) {
          throw new TicketServiceError(
            "Một hoặc nhiều thiết bị không thuộc phòng đã chọn.",
            400,
            "INVALID_ASSETS"
          );
        }
        for (const a of extraAssets) {
          assetItemMap.set(a.id, a.categoryId);
        }
      }

      for (const b of input.bulkItems) {
        const prev = bulkItemMap.get(b.categoryId) ?? 0;
        if (b.quantity > prev) {
          bulkItemMap.set(b.categoryId, b.quantity);
        }
      }

      const priorityRow = await tx.ticketPriority.findUnique({
        where: {
          organizationId_code: {
            organizationId: user.organizationId,
            code: input.priority,
          },
        },
        include: { slaPolicy: true },
      });
      if (!priorityRow || !priorityRow.isActive) {
        throw new TicketServiceError(
          "Độ ưu tiên không hợp lệ.",
          400,
          "INVALID_PRIORITY"
        );
      }

      const dueAt =
        priorityRow.slaPolicy?.targetHours &&
        priorityRow.slaPolicy.targetHours > 0
          ? new Date(
              now.getTime() + priorityRow.slaPolicy.targetHours * 60 * 60 * 1000
            )
          : null;

      const code = await generateTicketCode(tx, user.organizationId, now);
      const ticket = await tx.maintenanceTicket.create({
        data: {
          organizationId: user.organizationId,
          code,
          locationId: location.id,
          title: input.title,
          description: input.description,
          priority: priorityRow.code,
          status: TICKET_STATUS.NEW,
          sourceFaultReportId,
          createdById: user.id,
          dueAt,
        },
      });

      const itemsToCreate = [
        ...Array.from(assetItemMap.entries()).map(([assetId, categoryId]) => ({
          organizationId: user.organizationId,
          ticketId: ticket.id,
          assetId,
          categoryId,
          quantity: 1,
          outcome: "PENDING" as const,
        })),
        ...Array.from(bulkItemMap.entries()).map(([categoryId, quantity]) => ({
          organizationId: user.organizationId,
          ticketId: ticket.id,
          assetId: null,
          categoryId,
          quantity,
          outcome: "PENDING" as const,
        })),
      ];

      if (itemsToCreate.length > 0) {
        await tx.ticketItem.createMany({ data: itemsToCreate });
      }

      if (uniqueFaultIds.length > 0) {
        await tx.faultReport.updateMany({
          where: {
            id: { in: uniqueFaultIds },
            organizationId: user.organizationId,
          },
          data: {
            ticketId: ticket.id,
            status: FAULT_STATUS.ACKNOWLEDGED,
          },
        });
      }

      await tx.ticketEvent.create({
        data: {
          organizationId: user.organizationId,
          ticketId: ticket.id,
          type: "STATUS",
          actorId: user.id,
          content: `Khởi tạo phiếu ${code}`,
          metadata: { toStatus: TICKET_STATUS.NEW },
        },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "CREATE_TICKET",
          entityType: "MAINTENANCE_TICKET",
          entityId: ticket.id,
          afterData: {
            code,
            locationId: location.id,
            priority: priorityRow.code,
            faultCount: uniqueFaultIds.length,
            itemCount: itemsToCreate.length,
          },
        },
        tx
      );

      return ticket;
    },
    { maxWait: 5000, timeout: 15000 }
  );
}

/**
 * Giao phiếu sửa chữa cho kỹ thuật viên có quyền `ticket.work` trên phạm vi chứa phòng đó.
 */
export async function assignMaintenanceTicket(
  user: AuthUserContext,
  rawInput: AssignTicketInput
) {
  const input = assignTicketSchema.parse(rawInput);

  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const ticket = await tx.maintenanceTicket.findFirst({
      where: { id: input.ticketId, organizationId: user.organizationId },
      include: { location: { select: { id: true, code: true, path: true } } },
    });
    if (!ticket) {
      throw new TicketServiceError(
        "Không tìm thấy phiếu sửa chữa.",
        404,
        "TICKET_NOT_FOUND"
      );
    }

    const canAssign = await can(
      user,
      "ticket.assign",
      ticket.locationId,
      scopeStore
    );
    if (!canAssign) {
      throw new TicketServiceError(
        "Bạn không có quyền phân công phiếu sửa chữa tại phòng này.",
        403,
        "FORBIDDEN"
      );
    }

    if (
      ticket.status === TICKET_STATUS.DONE ||
      ticket.status === TICKET_STATUS.ACCEPTED ||
      ticket.status === TICKET_STATUS.CANCELLED
    ) {
      throw new TicketServiceError(
        "Không thể phân công phiếu đã hoàn tất hoặc đã hủy.",
        400,
        "INVALID_STATUS"
      );
    }

    const assignee = await tx.user.findFirst({
      where: {
        id: input.assigneeId,
        organizationId: user.organizationId,
        isActive: true,
      },
      select: { id: true, organizationId: true, isActive: true, name: true },
    });
    if (!assignee) {
      throw new TicketServiceError(
        "Kỹ thuật viên được chọn không tồn tại hoặc đã bị vô hiệu hóa.",
        400,
        "ASSIGNEE_NOT_FOUND"
      );
    }

    const assigneeCanWork = await can(
      assignee,
      "ticket.work",
      ticket.locationId,
      scopeStore
    );
    if (!assigneeCanWork) {
      throw new TicketServiceError(
        "Người được giao không có quyền thực hiện sửa chữa (ticket.work) trong phạm vi phòng này.",
        403,
        "ASSIGNEE_OUT_OF_SCOPE"
      );
    }

    const nextStatus =
      ticket.status === TICKET_STATUS.NEW
        ? TICKET_STATUS.ASSIGNED
        : ticket.status;

    const updated = await tx.maintenanceTicket.update({
      where: { id: ticket.id },
      data: {
        assignedToId: assignee.id,
        status: nextStatus,
      },
    });

    await tx.ticketEvent.create({
      data: {
        organizationId: user.organizationId,
        ticketId: ticket.id,
        type: "ASSIGN",
        actorId: user.id,
        content: `Giao phiếu cho ${assignee.name}${input.note ? ` (${input.note})` : ""}`,
        metadata: { assigneeId: assignee.id, nextStatus },
      },
    });

    await createOrMergeNotification(tx, {
      organizationId: user.organizationId,
      userIds: [assignee.id],
      type: "TICKET_ASSIGNED",
      dedupeKey: `ticket-assigned:${ticket.id}:${assignee.id}`,
      payload: {
        ticketId: ticket.id,
        ticketCode: ticket.code,
        locationId: ticket.locationId,
        locationCode: ticket.location.code,
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "ASSIGN_TICKET",
        entityType: "MAINTENANCE_TICKET",
        entityId: ticket.id,
        beforeData: {
          assignedToId: ticket.assignedToId,
          status: ticket.status,
        },
        afterData: {
          assignedToId: assignee.id,
          status: nextStatus,
        },
      },
      tx
    );

    return updated;
  }, { maxWait: 5000, timeout: 15000 });
}

export async function transitionTicketStatus(
  user: AuthUserContext,
  rawInput: TransitionTicketStatusInput
) {
  const input = transitionTicketStatusSchema.parse(rawInput);
  const now = new Date();

  return prisma.$transaction(
    async (tx) => {
      const scopeStore = createPrismaScopeStore(tx);
      const ticket = await tx.maintenanceTicket.findFirst({
        where: { id: input.ticketId, organizationId: user.organizationId },
        include: {
          location: { select: { id: true, code: true, path: true } },
          items: true,
          faultReports: { select: { id: true, status: true } },
        },
      });
      if (!ticket) {
        throw new TicketServiceError(
          "Không tìm thấy phiếu sửa chữa.",
          404,
          "TICKET_NOT_FOUND"
        );
      }

      if (!isTicketTransitionAllowed(ticket.status, input.toStatus)) {
        throw new TicketServiceError(
          `Không thể chuyển trạng thái từ ${ticket.status} sang ${input.toStatus}.`,
          400,
          "INVALID_TRANSITION"
        );
      }

      const [canAssign, canWork, canAccept, canCreate] = await Promise.all([
        can(user, "ticket.assign", ticket.locationId, scopeStore),
        can(user, "ticket.work", ticket.locationId, scopeStore),
        can(user, "ticket.accept", ticket.locationId, scopeStore),
        can(user, "ticket.create", ticket.locationId, scopeStore),
      ]);

      const isWorkerOrAssigner =
        (canWork && ticket.assignedToId === user.id) || canAssign;

      if (
        input.toStatus === TICKET_STATUS.IN_PROGRESS &&
        ticket.status === TICKET_STATUS.DONE
      ) {
        // Từ chối nghiệm thu: cần ticket.accept
        if (!canAccept) {
          throw new TicketServiceError(
            "Bạn không có quyền từ chối nghiệm thu phiếu sửa chữa.",
            403,
            "FORBIDDEN"
          );
        }
      } else if (
        input.toStatus === TICKET_STATUS.IN_PROGRESS ||
        input.toStatus === TICKET_STATUS.WAITING_PARTS ||
        input.toStatus === TICKET_STATUS.DONE
      ) {
        if (!isWorkerOrAssigner) {
          throw new TicketServiceError(
            "Chỉ kỹ thuật viên được giao hoặc người phân công mới được cập nhật tiến độ phiếu này.",
            403,
            "FORBIDDEN"
          );
        }
      } else if (input.toStatus === TICKET_STATUS.ACCEPTED) {
        if (!canAccept) {
          throw new TicketServiceError(
            "Bạn không có quyền nghiệm thu phiếu sửa chữa.",
            403,
            "FORBIDDEN"
          );
        }
        const cfg = await tx.appSetting.findUnique({
          where: {
            organizationId_key: {
              organizationId: user.organizationId,
              key: "ticket_config",
            },
          },
        });
        const allowSelfAccept = Boolean(
          (cfg?.value as { allowSelfAccept?: boolean } | null)?.allowSelfAccept
        );
        if (!allowSelfAccept && ticket.assignedToId === user.id) {
          throw new TicketServiceError(
            "Người thực hiện sửa chữa không được tự nghiệm thu phiếu của mình.",
            403,
            "SELF_ACCEPT_FORBIDDEN"
          );
        }
      } else if (input.toStatus === TICKET_STATUS.CANCELLED) {
        if (!canAssign && !canCreate) {
          throw new TicketServiceError(
            "Bạn không có quyền hủy phiếu sửa chữa.",
            403,
            "FORBIDDEN"
          );
        }
      }

      // Cập nhật kết quả từng hạng mục khi hoàn tất (DONE)
      if (input.itemOutcomes && input.itemOutcomes.length > 0) {
        for (const io of input.itemOutcomes) {
          await tx.ticketItem.updateMany({
            where: {
              id: io.itemId,
              ticketId: ticket.id,
              organizationId: user.organizationId,
            },
            data: { outcome: io.outcome },
          });
        }
      }

      const updateData: Prisma.MaintenanceTicketUpdateInput = {
        status: input.toStatus,
        ...(input.note !== undefined ? { resolutionNote: input.note } : {}),
      };

      if (
        input.toStatus === TICKET_STATUS.IN_PROGRESS &&
        !ticket.startedAt
      ) {
        updateData.startedAt = now;
      }
      if (input.toStatus === TICKET_STATUS.DONE) {
        updateData.completedAt = now;
      }
      if (input.toStatus === TICKET_STATUS.ACCEPTED) {
        updateData.acceptedAt = now;
        updateData.acceptedBy = { connect: { id: user.id } };
      }

      const updated = await tx.maintenanceTicket.update({
        where: { id: ticket.id },
        data: updateData,
      });

      // Khi ACCEPTED: cập nhật tài sản theo outcome, trả báo cáo hỏng về FIXED, giảm broken_quantity
      if (input.toStatus === TICKET_STATUS.ACCEPTED) {
        const latestItems = await tx.ticketItem.findMany({
          where: { ticketId: ticket.id, organizationId: user.organizationId },
        });

        const fixedAssetIds: string[] = [];
        const disposedAssetIds: string[] = [];

        for (const item of latestItems) {
          if (item.assetId) {
            if (item.outcome === "DISPOSED") {
              disposedAssetIds.push(item.assetId);
            } else if (item.outcome !== "WAITING_PARTS") {
              // Mặc định FIXED hoặc PENDING khi nghiệm thu đều đưa tài sản sửa được về ACTIVE
              fixedAssetIds.push(item.assetId);
            }
          } else if (item.outcome !== "WAITING_PARTS") {
            const stock = await tx.assetStock.findUnique({
              where: {
                organizationId_locationId_categoryId: {
                  organizationId: user.organizationId,
                  locationId: ticket.locationId,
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

        if (fixedAssetIds.length > 0) {
          const changed = await tx.$queryRaw<
            Array<{ id: string; category_id: string }>
          >`
            UPDATE "assets"
            SET "status" = ${ASSET_STATUS.ACTIVE},
                "updated_at" = NOW()
            WHERE "organization_id" = ${user.organizationId}
              AND "id" = ANY(${fixedAssetIds}::text[])
              AND "status" IN (${ASSET_STATUS.FAULTY}, ${ASSET_STATUS.UNDER_REPAIR})
            RETURNING "id", "category_id"
          `;
          if (changed.length > 0) {
            await tx.assetMovement.createMany({
              data: changed.map((a) => ({
                organizationId: user.organizationId,
                assetId: a.id,
                categoryId: a.category_id,
                fromLocationId: ticket.locationId,
                toLocationId: ticket.locationId,
                movementType: MOVEMENT_TYPE.TICKET_ACCEPTED,
                performedById: user.id,
                reason: `Nghiệm thu phiếu ${ticket.code}`,
              })),
            });
          }
        }

        if (disposedAssetIds.length > 0) {
          await tx.asset.updateMany({
            where: {
              organizationId: user.organizationId,
              id: { in: disposedAssetIds },
            },
            data: { status: ASSET_STATUS.DISPOSED },
          });
        }

        if (ticket.faultReports.length > 0) {
          await tx.faultReport.updateMany({
            where: {
              id: { in: ticket.faultReports.map((f) => f.id) },
              organizationId: user.organizationId,
            },
            data: {
              status: FAULT_STATUS.FIXED,
              closedAt: now,
              resolutionNote:
                input.note ?? `Đã nghiệm thu theo phiếu ${ticket.code}`,
            },
          });
        }
      }

      // Khi CANCELLED: gỡ liên kết báo cáo hỏng để có thể tạo phiếu khác nếu cần
      if (
        input.toStatus === TICKET_STATUS.CANCELLED &&
        ticket.faultReports.length > 0
      ) {
        await tx.faultReport.updateMany({
          where: {
            id: { in: ticket.faultReports.map((f) => f.id) },
            organizationId: user.organizationId,
          },
          data: {
            ticketId: null,
            status: FAULT_STATUS.NEW,
          },
        });
      }

      await tx.ticketEvent.create({
        data: {
          organizationId: user.organizationId,
          ticketId: ticket.id,
          type: "STATUS",
          actorId: user.id,
          content: `Đổi trạng thái ${ticket.status} → ${input.toStatus}${
            input.note ? `: ${input.note}` : ""
          }`,
          metadata: { fromStatus: ticket.status, toStatus: input.toStatus },
        },
      });

      await notifyUsersInLocationScope(tx, {
        organizationId: user.organizationId,
        locationPath: ticket.location.path,
        permissionCode: "ticket.read",
        type: "TICKET_STATUS",
        dedupeKey: `ticket-status:${ticket.id}:${input.toStatus}`,
        payload: {
          ticketId: ticket.id,
          ticketCode: ticket.code,
          ticketStatus: input.toStatus,
          locationId: ticket.locationId,
          locationCode: ticket.location.code,
        },
        excludeUserId: user.id,
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "TRANSITION_TICKET_STATUS",
          entityType: "MAINTENANCE_TICKET",
          entityId: ticket.id,
          beforeData: { status: ticket.status },
          afterData: { status: input.toStatus, note: input.note ?? null },
        },
        tx
      );

      return updated;
    },
    { maxWait: 5000, timeout: 20000 }
  );
}

export async function addTicketComment(
  user: AuthUserContext,
  rawInput: AddTicketCommentInput
) {
  const input = addTicketCommentSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const ticket = await tx.maintenanceTicket.findFirst({
      where: { id: input.ticketId, organizationId: user.organizationId },
      select: { id: true, locationId: true },
    });
    if (!ticket) {
      throw new TicketServiceError(
        "Không tìm thấy phiếu sửa chữa.",
        404,
        "TICKET_NOT_FOUND"
      );
    }
    const [canRead, canWork, canAssign] = await Promise.all([
      can(user, "ticket.read", ticket.locationId, scopeStore),
      can(user, "ticket.work", ticket.locationId, scopeStore),
      can(user, "ticket.assign", ticket.locationId, scopeStore),
    ]);
    if (!canRead && !canWork && !canAssign) {
      throw new TicketServiceError(
        "Bạn không có quyền bình luận trên phiếu này.",
        403,
        "FORBIDDEN"
      );
    }
    return tx.ticketEvent.create({
      data: {
        organizationId: user.organizationId,
        ticketId: ticket.id,
        type: "COMMENT",
        actorId: user.id,
        content: input.content,
      },
    });
  }, { maxWait: 5000, timeout: 15000 });
}

export async function addTicketCost(
  user: AuthUserContext,
  rawInput: AddTicketCostInput
) {
  const input = addTicketCostSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const scopeStore = createPrismaScopeStore(tx);
    const ticket = await tx.maintenanceTicket.findFirst({
      where: { id: input.ticketId, organizationId: user.organizationId },
      select: { id: true, locationId: true, code: true },
    });
    if (!ticket) {
      throw new TicketServiceError(
        "Không tìm thấy phiếu sửa chữa.",
        404,
        "TICKET_NOT_FOUND"
      );
    }
    const allowed = await can(
      user,
      "ticket.cost.manage",
      ticket.locationId,
      scopeStore
    );
    if (!allowed) {
      throw new TicketServiceError(
        "Bạn không có quyền ghi nhận chi phí sửa chữa.",
        403,
        "FORBIDDEN"
      );
    }

    if (input.supplierId) {
      const supplier = await tx.supplier.findFirst({
        where: { id: input.supplierId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!supplier) {
        throw new TicketServiceError(
          "Nhà cung cấp không tồn tại trong tổ chức.",
          400,
          "SUPPLIER_NOT_FOUND"
        );
      }
    }

    const cost = await tx.maintenanceCost.create({
      data: {
        organizationId: user.organizationId,
        ticketId: ticket.id,
        kind: input.kind,
        amount: BigInt(input.amount),
        supplierId: input.supplierId ?? null,
        description: input.description,
        createdById: user.id,
      },
    });

    await tx.ticketEvent.create({
      data: {
        organizationId: user.organizationId,
        ticketId: ticket.id,
        type: "COST",
        actorId: user.id,
        content: `Ghi nhận chi phí ${input.kind}: ${input.amount.toLocaleString("vi-VN")} đ`,
        metadata: { kind: input.kind, amount: input.amount },
      },
    });

    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "ADD_TICKET_COST",
        entityType: "MAINTENANCE_COST",
        entityId: cost.id,
        afterData: {
          ticketId: ticket.id,
          kind: input.kind,
          amount: input.amount,
        },
      },
      tx
    );

    return cost;
  }, { maxWait: 5000, timeout: 15000 });
}

export interface TicketListFilters {
  status?: string;
  priority?: string;
  locationId?: string;
  assignedToId?: string;
  mineOnly?: boolean;
  overdueOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export async function listScopedTickets(
  user: AuthUserContext,
  filters: TicketListFilters = {}
) {
  const canRead = await can(user, "ticket.read", filters.locationId ?? null);
  const canAssign = await can(user, "ticket.assign", filters.locationId ?? null);
  const canCreate = await can(user, "ticket.create", filters.locationId ?? null);
  const canWork = await can(user, "ticket.work", filters.locationId ?? null);

  if (!canRead && !canAssign && !canCreate && !canWork) {
    return {
      tickets: [],
      total: 0,
      page: 1,
      pageSize: 20,
      canCreate: false,
      canAssign: false,
    };
  }

  const locationFilter = await scopedLocationFilter(user);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const now = new Date();

  const where: Prisma.MaintenanceTicketWhereInput = {
    organizationId: user.organizationId,
    location: locationFilter,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
    ...(filters.mineOnly
      ? { assignedToId: user.id }
      : filters.assignedToId
      ? { assignedToId: filters.assignedToId }
      : {}),
    ...(filters.overdueOnly
      ? {
          dueAt: { lt: now },
          status: {
            notIn: [
              TICKET_STATUS.DONE,
              TICKET_STATUS.ACCEPTED,
              TICKET_STATUS.CANCELLED,
            ],
          },
        }
      : {}),
  };

  const [total, tickets] = await Promise.all([
    prisma.maintenanceTicket.count({ where }),
    prisma.maintenanceTicket.findMany({
      where,
      orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        location: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true } },
        costs: { select: { amount: true } },
        _count: { select: { items: true } },
      },
    }),
  ]);

  return {
    tickets,
    total,
    page,
    pageSize,
    canCreate,
    canAssign,
  };
}

export async function getTicketDetail(user: AuthUserContext, ticketId: string) {
  const ticket = await prisma.maintenanceTicket.findFirst({
    where: { id: ticketId, organizationId: user.organizationId },
    include: {
      location: { select: { id: true, code: true, name: true, path: true } },
      createdBy: { select: { id: true, name: true } },
      assignedTo: { select: { id: true, name: true } },
      acceptedBy: { select: { id: true, name: true } },
      items: {
        include: {
          asset: { select: { id: true, assetCode: true, name: true, status: true } },
          category: { select: { id: true, code: true, name: true } },
        },
      },
      events: {
        orderBy: { createdAt: "asc" },
        include: { actor: { select: { id: true, name: true } } },
      },
      costs: {
        orderBy: { createdAt: "desc" },
        include: {
          supplier: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
      },
      faultReports: {
        include: {
          attachments: {
            select: { id: true, blobUrl: true, sizeBytes: true },
          },
        },
      },
    },
  });

  if (!ticket) {
    throw new TicketServiceError(
      "Không tìm thấy phiếu sửa chữa.",
      404,
      "TICKET_NOT_FOUND"
    );
  }

  const [canRead, canAssign, canWork, canAccept, canCost] = await Promise.all([
    can(user, "ticket.read", ticket.locationId),
    can(user, "ticket.assign", ticket.locationId),
    can(user, "ticket.work", ticket.locationId),
    can(user, "ticket.accept", ticket.locationId),
    can(user, "ticket.cost.manage", ticket.locationId),
  ]);

  if (!canRead && !canAssign && !canWork && !canAccept) {
    throw new TicketServiceError(
      "Bạn không có quyền xem phiếu sửa chữa này.",
      403,
      "FORBIDDEN"
    );
  }

  // Danh sách kỹ thuật viên có `ticket.work` trong phạm vi chứa phòng này
  const candidateScopes = await prisma.userScope.findMany({
    where: {
      organizationId: user.organizationId,
      user: { isActive: true },
      role: { rolePermissions: { some: { permission: { code: "ticket.work" } } } },
    },
    select: {
      user: { select: { id: true, name: true, email: true } },
      location: { select: { path: true } },
    },
  });

  const technicianMap = new Map<string, { id: string; name: string; email: string }>();
  for (const s of candidateScopes) {
    if (!s.location || ticket.location.path.startsWith(s.location.path)) {
      technicianMap.set(s.user.id, s.user);
    }
  }

  const suppliers = await prisma.supplier.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  const totalCost = ticket.costs.reduce(
    (sum, c) => sum + c.amount,
    BigInt(0)
  );

  return {
    ticket,
    totalCost,
    technicians: Array.from(technicianMap.values()),
    suppliers,
    permissions: {
      canAssign,
      canWork,
      canAccept,
      canCost,
    },
  };
}

export async function getAssetHistory(user: AuthUserContext, assetId: string) {
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, organizationId: user.organizationId },
    include: {
      location: { select: { id: true, code: true, name: true } },
      category: { select: { id: true, code: true, name: true } },
    },
  });
  if (!asset) {
    throw new TicketServiceError("Không tìm thấy tài sản.", 404, "ASSET_NOT_FOUND");
  }

  const allowed = await can(user, "asset.read", asset.locationId);
  if (!allowed) {
    throw new TicketServiceError(
      "Bạn không có quyền xem lịch sử tài sản này.",
      403,
      "FORBIDDEN"
    );
  }

  const [movements, faultItems, ticketItems] = await Promise.all([
    prisma.assetMovement.findMany({
      where: { organizationId: user.organizationId, assetId: asset.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        fromLocation: { select: { code: true } },
        toLocation: { select: { code: true } },
        performedBy: { select: { name: true } },
      },
    }),
    prisma.faultReportItem.findMany({
      where: { organizationId: user.organizationId, assetId: asset.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        report: {
          include: {
            issueType: { select: { name: true } },
          },
        },
      },
    }),
    prisma.ticketItem.findMany({
      where: { organizationId: user.organizationId, assetId: asset.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        ticket: {
          include: {
            costs: { select: { amount: true } },
          },
        },
      },
    }),
  ]);

  let totalCost = BigInt(0);
  const seenTicketIds = new Set<string>();
  for (const ti of ticketItems) {
    if (seenTicketIds.has(ti.ticket.id)) continue;
    seenTicketIds.add(ti.ticket.id);
    for (const c of ti.ticket.costs) {
      totalCost += c.amount;
    }
  }

  return {
    asset,
    movements,
    faultItems,
    ticketItems,
    faultCount: faultItems.length,
    totalCost,
  };
}

export async function listSuppliers(user: AuthUserContext) {
  const canManage = await can(user, "supplier.manage", null);
  const canCost = await can(user, "ticket.cost.manage", null);
  if (!canManage && !canCost) {
    return { suppliers: [], canManage: false };
  }
  const suppliers = await prisma.supplier.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { name: "asc" },
  });
  return { suppliers, canManage };
}

export async function upsertSupplier(
  user: AuthUserContext,
  rawInput: UpsertSupplierInput
) {
  const input = upsertSupplierSchema.parse(rawInput);
  const allowed = await can(user, "supplier.manage", null);
  if (!allowed) {
    throw new TicketServiceError(
      "Bạn không có quyền quản lý nhà cung cấp.",
      403,
      "FORBIDDEN"
    );
  }

  if (!input.id) {
    return prisma.supplier.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        contactInfo: input.contactInfo || null,
        notes: input.notes || null,
        isActive: input.isActive,
      },
    });
  }

  const existing = await prisma.supplier.findFirst({
    where: { id: input.id, organizationId: user.organizationId },
  });
  if (!existing) {
    throw new TicketServiceError(
      "Không tìm thấy nhà cung cấp.",
      404,
      "SUPPLIER_NOT_FOUND"
    );
  }
  return prisma.supplier.update({
    where: { id: existing.id },
    data: {
      name: input.name,
      contactInfo: input.contactInfo || null,
      notes: input.notes || null,
      isActive: input.isActive,
    },
  });
}

export async function listSlaPolicies(user: AuthUserContext) {
  const policies = await prisma.ticketPriority.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    orderBy: { sortOrder: "asc" },
    include: { slaPolicy: true },
  });
  return policies;
}

export async function updateSlaPolicy(
  user: AuthUserContext,
  rawInput: UpdateSlaPolicyInput
) {
  const input = updateSlaPolicySchema.parse(rawInput);
  const allowed = await can(user, "catalog.manage", null);
  if (!allowed) {
    throw new TicketServiceError(
      "Bạn không có quyền cấu hình chính sách SLA.",
      403,
      "FORBIDDEN"
    );
  }
  const priority = await prisma.ticketPriority.findFirst({
    where: { id: input.priorityId, organizationId: user.organizationId },
    select: { id: true },
  });
  if (!priority) {
    throw new TicketServiceError("Không tìm thấy độ ưu tiên.", 404, "NOT_FOUND");
  }
  return prisma.slaPolicy.upsert({
    where: { priorityId: priority.id },
    create: {
      organizationId: user.organizationId,
      priorityId: priority.id,
      targetHours: input.targetHours,
    },
    update: { targetHours: input.targetHours },
  });
}
