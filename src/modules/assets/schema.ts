import { z } from "zod";

export const assetCodeSchema = z
  .string()
  .trim()
  .min(1, "Mã tài sản không được để trống")
  .max(64, "Mã tài sản tối đa 64 ký tự");

export const attributeFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1, "Mã trường không được để trống")
    .regex(/^[a-zA-Z0-9_]+$/, "Mã trường chỉ gồm chữ, số và dấu gạch dưới"),
  label: z.string().trim().min(1, "Tên hiển thị của trường không được để trống"),
  type: z.enum(["text", "number", "date", "select"]),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1)).optional(),
});

export type AttributeField = z.infer<typeof attributeFieldSchema>;

export const assetCategoryInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  code: z
    .string()
    .trim()
    .min(1, "Mã loại tài sản không được để trống")
    .max(50, "Mã loại tài sản tối đa 50 ký tự"),
  name: z
    .string()
    .trim()
    .min(1, "Tên loại tài sản không được để trống")
    .max(120, "Tên loại tài sản tối đa 120 ký tự"),
  shortCode: z
    .string()
    .trim()
    .max(20, "Ký hiệu viết tắt tối đa 20 ký tự")
    .nullable()
    .optional(),
  trackingMode: z.enum(["SERIALIZED", "BULK"]),
  codePattern: z.string().trim().max(80).nullable().optional(),
  attributeSchema: z.array(attributeFieldSchema).default([]),
  isActive: z.boolean().default(true),
});

export type AssetCategoryInput = z.infer<typeof assetCategoryInputSchema>;

export const MAX_BATCH_ASSETS = 500;

export const batchCreateAssetsSchema = z
  .object({
    locationId: z.string().trim().min(1, "Vui lòng chọn phòng đặt tài sản"),
    categoryId: z.string().trim().min(1, "Vui lòng chọn loại tài sản"),
    codePrefix: z
      .string()
      .trim()
      .min(1, "Tiền tố mã tài sản không được để trống")
      .max(40, "Tiền tố tối đa 40 ký tự"),
    startNumber: z.coerce.number().int().min(1, "Số bắt đầu >= 1"),
    endNumber: z.coerce.number().int().min(1, "Số kết thúc >= 1"),
    numberPadding: z.coerce.number().int().min(1).max(4).default(1),
    namePrefix: z
      .string()
      .trim()
      .min(1, "Tên tài sản không được để trống")
      .max(100, "Tên tài sản tối đa 100 ký tự"),
    status: z.string().trim().min(1, "Vui lòng chọn trạng thái"),
    notes: z.string().trim().max(300).nullable().optional(),
    skipExisting: z.boolean().default(false),
    attributesJson: z.record(z.string(), z.unknown()).default({}),
  })
  .refine((d) => d.endNumber >= d.startNumber, {
    message: "Số kết thúc phải lớn hơn hoặc bằng số bắt đầu",
    path: ["endNumber"],
  })
  .refine((d) => d.endNumber - d.startNumber + 1 <= MAX_BATCH_ASSETS, {
    message: `Mỗi lần chỉ được sinh tối đa ${MAX_BATCH_ASSETS} mã tài sản`,
    path: ["endNumber"],
  });

export type BatchCreateAssetsInput = z.infer<typeof batchCreateAssetsSchema>;

