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
  trackingMode: z.enum(["SERIALIZED", "BULK"]),
  codePattern: z.string().trim().max(80).nullable().optional(),
  attributeSchema: z.array(attributeFieldSchema).default([]),
  isActive: z.boolean().default(true),
});

export type AssetCategoryInput = z.infer<typeof assetCategoryInputSchema>;
