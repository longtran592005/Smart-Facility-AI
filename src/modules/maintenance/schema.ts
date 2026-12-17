import { z } from "zod";

export const FAULT_TRUST_VALUES = [
  "VERIFIED",
  "UNVERIFIED",
  "CORROBORATED",
  "REJECTED",
] as const;

export const FAULT_STATUS_VALUES = [
  "NEW",
  "ACKNOWLEDGED",
  "FIXED",
  "REJECTED",
] as const;

export const FAULT_SOURCE_VALUES = ["QR", "WEB", "CHAT_FUTURE"] as const;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const SEAT_ORIENTATIONS = [
  "FRONT_TO_BACK",
  "BACK_TO_FRONT",
  "LEFT_TO_RIGHT",
  "RIGHT_TO_LEFT",
] as const;

export const faultAttachmentInputSchema = z.object({
  blobUrl: z
    .string()
    .trim()
    .url("Đường dẫn ảnh đính kèm không hợp lệ"),
  sizeBytes: z
    .number()
    .int()
    .positive("Kích thước ảnh không hợp lệ")
    .max(262_144, "Ảnh đính kèm vượt quá 256KB"),
  contentType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES, {
    error: "Chỉ chấp nhận ảnh định dạng JPEG, PNG hoặc WebP",
  }),
});

export const faultBulkItemInputSchema = z.object({
  categoryId: z.string().trim().min(1, "Vui lòng chọn loại thiết bị"),
  quantity: z
    .number()
    .int("Số lượng phải là số nguyên")
    .min(1, "Số lượng báo hỏng tối thiểu là 1")
    .max(10_000, "Số lượng báo hỏng không hợp lệ"),
});

export const submitFaultReportSchema = z
  .object({
    locationId: z.string().trim().min(1, "Vui lòng chọn phòng/vị trí"),
    issueTypeId: z.string().trim().min(1, "Vui lòng chọn loại lỗi"),
    description: z
      .string()
      .trim()
      .max(500, "Mô tả sự cố tối đa 500 ký tự")
      .optional()
      .default(""),
    assetIds: z
      .array(z.string().trim().min(1))
      .max(120, "Mỗi báo cáo chỉ chọn tối đa 120 thiết bị")
      .optional()
      .default([]),
    bulkItems: z
      .array(faultBulkItemInputSchema)
      .max(50, "Tối đa 50 nhóm thiết bị số lượng trong một báo cáo")
      .optional()
      .default([]),
    attachmentIds: z
      .array(z.string().trim().min(1, "Mã tệp đính kèm không hợp lệ"))
      .max(3, "Tối đa 3 ảnh đính kèm")
      .optional()
      .default([]),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Khóa idempotency không hợp lệ")
      .max(128, "Khóa idempotency quá dài")
      .optional(),
    source: z.enum(FAULT_SOURCE_VALUES).optional().default("WEB"),
    honeypot: z.string().optional().default(""),
  })
  .superRefine((data, ctx) => {
    if (data.assetIds.length === 0 && data.bulkItems.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Vui lòng chọn ít nhất một thiết bị hoặc loại tài sản cần báo hỏng",
        path: ["assetIds"],
      });
    }
  });

export const updateFaultStatusSchema = z.object({
  reportId: z.string().trim().min(1, "Thiếu mã báo cáo"),
  action: z.enum(["ACKNOWLEDGE", "REJECT", "FIX", "CORROBORATE"], {
    error: "Thao tác xử lý không hợp lệ",
  }),
  resolutionNote: z
    .string()
    .trim()
    .max(500, "Ghi chú xử lý tối đa 500 ký tự")
    .optional(),
});

export const resolveFaultGroupSchema = z.object({
  reportIds: z
    .array(z.string().trim().min(1))
    .min(1, "Cần ít nhất một báo cáo để xử lý")
    .max(200, "Tối đa 200 báo cáo mỗi lần"),
  action: z.enum(["ACKNOWLEDGE", "REJECT", "FIX"], {
    error: "Thao tác xử lý không hợp lệ",
  }),
  resolutionNote: z
    .string()
    .trim()
    .max(500, "Ghi chú xử lý tối đa 500 ký tự")
    .optional(),
});

export const seatPositionInputSchema = z.object({
  assetId: z.string().trim().min(1, "Thiếu mã thiết bị"),
  rowIndex: z.number().int().min(1, "Chỉ số hàng tối thiểu là 1"),
  colIndex: z.number().int().min(1, "Chỉ số cột tối thiểu là 1"),
});

export const updateSeatLayoutSchema = z
  .object({
    locationId: z.string().trim().min(1, "Thiếu mã phòng"),
    rows: z
      .number()
      .int()
      .min(1, "Số hàng tối thiểu là 1")
      .max(30, "Số hàng tối đa là 30"),
    cols: z
      .number()
      .int()
      .min(1, "Số cột tối thiểu là 1")
      .max(60, "Số cột tối đa là 60"),
    orientation: z.enum(SEAT_ORIENTATIONS).default("FRONT_TO_BACK"),
    rowLabels: z.array(z.string().trim().min(1).max(40)).optional(),
    isEstimated: z.boolean().default(false),
    positions: z.array(seatPositionInputSchema).max(1800),
  })
  .superRefine((data, ctx) => {
    const seenCells = new Set<string>();
    const seenAssets = new Set<string>();
    for (let i = 0; i < data.positions.length; i += 1) {
      const pos = data.positions[i];
      if (pos.rowIndex > data.rows || pos.colIndex > data.cols) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Vị trí ghế vượt quá kích thước lưới",
          path: ["positions", i],
        });
      }
      const cellKey = `${pos.rowIndex}:${pos.colIndex}`;
      if (seenCells.has(cellKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hai thiết bị không thể nằm cùng một ô trên sơ đồ",
          path: ["positions", i],
        });
      }
      seenCells.add(cellKey);
      if (seenAssets.has(pos.assetId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Một thiết bị chỉ được gán vào một vị trí",
          path: ["positions", i],
        });
      }
      seenAssets.add(pos.assetId);
    }
  });

export const updateRoomThresholdSchema = z
  .object({
    locationId: z.string().trim().min(1, "Thiếu mã phòng"),
    minAvailableThreshold: z
      .number()
      .int("Ngưỡng phải là số nguyên")
      .min(0, "Ngưỡng không được âm")
      .max(5000, "Ngưỡng không hợp lệ")
      .nullable(),
    minAvailableCategoryId: z
      .string()
      .trim()
      .min(1, "Thiếu mã loại tài sản")
      .nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.minAvailableThreshold !== null && !data.minAvailableCategoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Vui lòng chọn loại tài sản khi đặt ngưỡng cảnh báo tối thiểu",
        path: ["minAvailableCategoryId"],
      });
    }
  });

export type SubmitFaultReportInput = z.infer<typeof submitFaultReportSchema>;
export type UpdateFaultStatusInput = z.infer<typeof updateFaultStatusSchema>;
export type ResolveFaultGroupInput = z.infer<typeof resolveFaultGroupSchema>;
export type UpdateSeatLayoutInput = z.infer<typeof updateSeatLayoutSchema>;
export type UpdateRoomThresholdInput = z.infer<typeof updateRoomThresholdSchema>;
