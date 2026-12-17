import { z } from "zod";

export const TICKET_OUTCOME_VALUES = [
  "PENDING",
  "FIXED",
  "DISPOSED",
  "WAITING_PARTS",
] as const;

export const MAINTENANCE_COST_KINDS = ["LABOR", "PARTS", "OTHER"] as const;

export const createTicketSchema = z
  .object({
    locationId: z.string().trim().min(1).optional(),
    faultReportIds: z.array(z.string().trim().min(1)).max(100).optional().default([]),
    title: z
      .string()
      .trim()
      .min(3, "Tiêu đề phiếu tối thiểu 3 ký tự")
      .max(200, "Tiêu đề phiếu tối đa 200 ký tự"),
    description: z
      .string()
      .trim()
      .max(1000, "Mô tả tối đa 1000 ký tự")
      .optional()
      .default(""),
    priority: z.string().trim().min(1, "Vui lòng chọn độ ưu tiên").default("NORMAL"),
    assetIds: z.array(z.string().trim().min(1)).max(120).optional().default([]),
    bulkItems: z
      .array(
        z.object({
          categoryId: z.string().trim().min(1),
          quantity: z.number().int().min(1).max(10_000),
        })
      )
      .max(50)
      .optional()
      .default([]),
  })
  .superRefine((data, ctx) => {
    if (data.faultReportIds.length === 0 && !data.locationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Vui lòng chọn phòng/vị trí hoặc báo cáo hỏng nguồn",
        path: ["locationId"],
      });
    }
  });

export const assignTicketSchema = z.object({
  ticketId: z.string().trim().min(1, "Thiếu mã phiếu"),
  assigneeId: z.string().trim().min(1, "Vui lòng chọn kỹ thuật viên"),
  note: z.string().trim().max(300).optional(),
});

export const transitionTicketStatusSchema = z.object({
  ticketId: z.string().trim().min(1, "Thiếu mã phiếu"),
  toStatus: z.enum([
    "NEW",
    "ASSIGNED",
    "IN_PROGRESS",
    "WAITING_PARTS",
    "DONE",
    "ACCEPTED",
    "CANCELLED",
  ]),
  note: z.string().trim().max(500).optional(),
  itemOutcomes: z
    .array(
      z.object({
        itemId: z.string().trim().min(1),
        outcome: z.enum(TICKET_OUTCOME_VALUES),
      })
    )
    .optional(),
});

export const addTicketCommentSchema = z.object({
  ticketId: z.string().trim().min(1, "Thiếu mã phiếu"),
  content: z
    .string()
    .trim()
    .min(1, "Nội dung bình luận không được trống")
    .max(500, "Bình luận tối đa 500 ký tự"),
});

export const addTicketCostSchema = z.object({
  ticketId: z.string().trim().min(1, "Thiếu mã phiếu"),
  kind: z.enum(MAINTENANCE_COST_KINDS),
  amount: z
    .number()
    .int("Số tiền phải là số nguyên (VND)")
    .min(0, "Số tiền không được âm")
    .max(10_000_000_000, "Số tiền vượt quá giới hạn cho phép"),
  supplierId: z.string().trim().min(1).nullable().optional(),
  description: z.string().trim().max(300).optional().default(""),
});

export const upsertSupplierSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(2, "Tên nhà cung cấp tối thiểu 2 ký tự")
    .max(150),
  contactInfo: z.string().trim().max(300).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
  isActive: z.boolean().default(true),
});

export const updateSlaPolicySchema = z.object({
  priorityId: z.string().trim().min(1),
  targetHours: z.number().int().min(1).max(720).nullable(),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type AssignTicketInput = z.infer<typeof assignTicketSchema>;
export type TransitionTicketStatusInput = z.infer<typeof transitionTicketStatusSchema>;
export type AddTicketCommentInput = z.infer<typeof addTicketCommentSchema>;
export type AddTicketCostInput = z.infer<typeof addTicketCostSchema>;
export type UpsertSupplierInput = z.infer<typeof upsertSupplierSchema>;
export type UpdateSlaPolicyInput = z.infer<typeof updateSlaPolicySchema>;
