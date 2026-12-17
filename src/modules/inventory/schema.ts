import { z } from "zod";

export const INVENTORY_RESULT_VALUES = [
  "OK",
  "MISSING",
  "FAULTY",
  "MISPLACED",
  "EXTRA",
  "UNCOUNTED",
] as const;

export const createInventorySessionSchema = z.object({
  locationId: z.string().trim().min(1, "Vui lòng chọn phòng/tầng/tòa kiểm kê"),
  note: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự").optional(),
});

export const saveInventoryRecordItemSchema = z.object({
  recordId: z.string().trim().min(1),
  result: z.enum(INVENTORY_RESULT_VALUES),
  countedQty: z.number().int().min(0).max(100_000).nullable().optional(),
  countedBrokenQty: z.number().int().min(0).max(100_000).nullable().optional(),
  misplacedLocationId: z.string().trim().min(1).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
});

export const saveInventoryDraftSchema = z.object({
  sessionId: z.string().trim().min(1, "Thiếu mã đợt kiểm kê"),
  items: z
    .array(saveInventoryRecordItemSchema)
    .min(1, "Không có dòng kiểm kê nào để lưu")
    .max(500, "Mỗi lần lưu tối đa 500 dòng"),
});

export const sessionIdInputSchema = z.object({
  sessionId: z.string().trim().min(1, "Thiếu mã đợt kiểm kê"),
});

export type CreateInventorySessionInput = z.infer<
  typeof createInventorySessionSchema
>;
export type SaveInventoryDraftInput = z.infer<typeof saveInventoryDraftSchema>;
