import { z } from "zod";
import { ENTITY_TYPE } from "@/lib/constants";

export const roomTypeInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  code: z
    .string()
    .trim()
    .min(1, "Mã loại phòng không được để trống")
    .max(50, "Mã loại phòng tối đa 50 ký tự"),
  name: z
    .string()
    .trim()
    .min(1, "Tên loại phòng không được để trống")
    .max(120, "Tên loại phòng tối đa 120 ký tự"),
  description: z.string().trim().max(300).nullable().optional(),
  defaultCapacity: z.preprocess(
    (val) => (val === "" || val === null || val === undefined ? null : Number(val)),
    z.number().int().min(1, "Sức chứa phải >= 1").nullable()
  ),
  isActive: z.boolean().default(true),
});

export type RoomTypeInput = z.infer<typeof roomTypeInputSchema>;

export const locationTypeInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  code: z
    .string()
    .trim()
    .min(1, "Mã loại vị trí không được để trống")
    .max(50, "Mã loại vị trí tối đa 50 ký tự"),
  name: z
    .string()
    .trim()
    .min(1, "Tên loại vị trí không được để trống")
    .max(120, "Tên loại vị trí tối đa 120 ký tự"),
  levelOrder: z.coerce.number().int().min(1, "Thứ tự cấp phải >= 1"),
  canBeRoot: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type LocationTypeInput = z.infer<typeof locationTypeInputSchema>;

export const systemStatusInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  entityType: z.enum([ENTITY_TYPE.LOCATION, ENTITY_TYPE.ASSET]),
  code: z
    .string()
    .trim()
    .min(1, "Mã trạng thái không được để trống")
    .max(50, "Mã trạng thái tối đa 50 ký tự"),
  name: z
    .string()
    .trim()
    .min(1, "Tên trạng thái không được để trống")
    .max(120, "Tên trạng thái tối đa 120 ký tự"),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Màu sắc phải ở dạng hex (#RRGGBB)"),
  sortOrder: z.coerce.number().int().min(0).default(0),
  isDefault: z.boolean().default(false),
  hidesFromScope: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type SystemStatusInput = z.infer<typeof systemStatusInputSchema>;

export const roomTemplateItemInputSchema = z.object({
  categoryId: z.string().trim().min(1, "Vui lòng chọn loại tài sản"),
  defaultQuantity: z.coerce.number().int().min(1, "Số lượng mặc định phải >= 1"),
  isEstimated: z.boolean().default(true),
});

export const roomTemplateInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  roomTypeId: z.string().trim().min(1, "Vui lòng chọn loại phòng"),
  code: z
    .string()
    .trim()
    .min(1, "Mã mẫu phòng không được để trống")
    .max(50, "Mã mẫu phòng tối đa 50 ký tự"),
  name: z
    .string()
    .trim()
    .min(1, "Tên mẫu phòng không được để trống")
    .max(120, "Tên mẫu phòng tối đa 120 ký tự"),
  description: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().default(true),
  items: z.array(roomTemplateItemInputSchema).min(1, "Mẫu phòng cần ít nhất 1 dòng tài sản"),
});

export type RoomTemplateInput = z.infer<typeof roomTemplateInputSchema>;

