import { z } from "zod";

const TIME_HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const recurrenceRuleSchema = z
  .object({
    dayOfWeek: z.number().int().min(1).max(7),
    startDate: z
      .string()
      .regex(DATE_YYYY_MM_DD_REGEX, "Ngày bắt đầu phải có dạng YYYY-MM-DD"),
    startTime: z
      .string()
      .regex(TIME_HH_MM_REGEX, "Giờ bắt đầu phải có dạng HH:mm"),
    endTime: z
      .string()
      .regex(TIME_HH_MM_REGEX, "Giờ kết thúc phải có dạng HH:mm"),
    weekCount: z
      .number()
      .int()
      .min(1, "Số tuần tối thiểu là 1")
      .max(60, "Tối đa 60 buổi lặp trong một lần tạo"),
  })
  .superRefine((data, ctx) => {
    if (data.endTime <= data.startTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Giờ kết thúc phải sau giờ bắt đầu",
        path: ["endTime"],
      });
    }
  });

export const createAllocationSchema = z
  .object({
    locationId: z.string().trim().min(1, "Vui lòng chọn phòng"),
    partyId: z.string().trim().min(1, "Vui lòng chọn đơn vị/lớp sử dụng"),
    purposeId: z.string().trim().min(1, "Vui lòng chọn mục đích sử dụng"),
    title: z
      .string()
      .trim()
      .min(2, "Tiêu đề tối thiểu 2 ký tự")
      .max(200, "Tiêu đề tối đa 200 ký tự"),
    headcount: z.number().int().min(1).max(5000).nullable().optional(),
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    recurrence: recurrenceRuleSchema.optional(),
    skipConflicts: z.boolean().optional().default(false),
    previewOnly: z.boolean().optional().default(false),
    portableAssetIds: z.array(z.string().trim().min(1)).max(20).optional().default([]),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.recurrence && (!data.startsAt || !data.endsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cần chọn thời gian bắt đầu/kết thúc hoặc quy tắc lặp",
        path: ["startsAt"],
      });
    }
  });

export const cancelAllocationSchema = z.object({
  allocationId: z.string().trim().min(1).optional(),
  seriesId: z.string().trim().min(1).optional(),
});

export const suggestRoomsCriteriaSchema = z.object({
  startsAt: z.string().min(1, "Thiếu thời gian bắt đầu"),
  endsAt: z.string().min(1, "Thiếu thời gian kết thúc"),
  headcount: z.number().int().min(1).max(5000).nullable().optional(),
  roomTypeId: z.string().trim().min(1).nullable().optional(),
  preferredFloorId: z.string().trim().min(1).nullable().optional(),
  preferredBuildingId: z.string().trim().min(1).nullable().optional(),
  requiredCategories: z
    .array(
      z.object({
        categoryId: z.string().trim().min(1),
        minActiveCount: z.number().int().min(1).max(500),
      })
    )
    .optional()
    .default([]),
});

export const createRoomRequestSchema = z.object({
  partyId: z.string().trim().min(1, "Vui lòng chọn đơn vị sử dụng"),
  purposeId: z.string().trim().min(1, "Vui lòng chọn mục đích"),
  preferredLocationId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().min(2, "Tiêu đề tối thiểu 2 ký tự").max(200),
  headcount: z.number().int().min(1).max(5000).nullable().optional(),
  startsAt: z.string().min(1, "Vui lòng chọn giờ bắt đầu"),
  endsAt: z.string().min(1, "Vui lòng chọn giờ kết thúc"),
  requiredCategories: z
    .array(
      z.object({
        categoryId: z.string().trim().min(1),
        minActiveCount: z.number().int().min(1).max(500),
      })
    )
    .optional()
    .default([]),
});

export const decideRoomRequestSchema = z.object({
  requestId: z.string().trim().min(1, "Thiếu mã đề nghị"),
  decision: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
  targetLocationId: z.string().trim().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const returnBorrowedAssetSchema = z.object({
  allocationAssetId: z.string().trim().min(1),
  isDamaged: z.boolean().default(false),
  conditionNote: z.string().trim().max(500).optional().default(""),
  issueTypeId: z.string().trim().min(1).optional(),
});

export const upsertPartySchema = z.object({
  id: z.string().trim().min(1).optional(),
  partyTypeId: z.string().trim().min(1, "Vui lòng chọn loại đơn vị"),
  code: z.string().trim().min(1, "Mã đơn vị không được trống").max(60),
  name: z.string().trim().min(2, "Tên đơn vị tối thiểu 2 ký tự").max(150),
  headcount: z.number().int().min(1).max(5000).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const upsertClassPeriodSchema = z.object({
  id: z.string().trim().min(1).optional(),
  periodNumber: z.number().int().min(1).max(20),
  name: z.string().trim().min(1, "Tên tiết không được trống").max(60),
  startTime: z.string().regex(TIME_HH_MM_REGEX, "Giờ bắt đầu dạng HH:mm"),
  endTime: z.string().regex(TIME_HH_MM_REGEX, "Giờ kết thúc dạng HH:mm"),
  isActive: z.boolean().default(true),
});

export const upsertAllocationPurposeSchema = z.object({
  id: z.string().trim().min(1).optional(),
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(2).max(120),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});

export const updateRoomCapacitySchema = z.object({
  locationId: z.string().trim().min(1),
  capacity: z.number().int().min(1, "Sức chứa phải lớn hơn 0").max(5000).nullable(),
});

export type CreateAllocationInput = z.infer<typeof createAllocationSchema>;
export type SuggestRoomsCriteria = z.infer<typeof suggestRoomsCriteriaSchema>;
export type CreateRoomRequestInput = z.infer<typeof createRoomRequestSchema>;
export type DecideRoomRequestInput = z.infer<typeof decideRoomRequestSchema>;
export type ReturnBorrowedAssetInput = z.infer<typeof returnBorrowedAssetSchema>;
export type UpsertPartyInput = z.infer<typeof upsertPartySchema>;
export type UpsertClassPeriodInput = z.infer<typeof upsertClassPeriodSchema>;
export type UpsertAllocationPurposeInput = z.infer<
  typeof upsertAllocationPurposeSchema
>;
export type UpdateRoomCapacityInput = z.infer<typeof updateRoomCapacitySchema>;
