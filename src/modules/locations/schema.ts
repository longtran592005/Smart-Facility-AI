import { z } from "zod";

export const locationCodeSchema = z
  .string()
  .trim()
  .min(1, "Mã vị trí không được để trống")
  .max(50, "Mã vị trí tối đa 50 ký tự");

export const createLocationSchema = z.object({
  parentId: z.string().trim().min(1).nullable().optional(),
  typeId: z.string().trim().min(1, "Vui lòng chọn loại vị trí"),
  roomTypeId: z.string().trim().min(1).nullable().optional(),
  code: locationCodeSchema,
  name: z
    .string()
    .trim()
    .min(1, "Tên vị trí không được để trống")
    .max(150, "Tên vị trí tối đa 150 ký tự"),
  sortOrder: z.coerce.number().int().min(0).default(0),
  status: z.string().trim().min(1, "Vui lòng chọn trạng thái"),
  needsVerification: z.boolean().default(false),
});

export type CreateLocationInput = z.infer<typeof createLocationSchema>;

export const updateLocationSchema = z.object({
  id: z.string().trim().min(1, "Thiếu mã định danh vị trí"),
  roomTypeId: z.string().trim().min(1).nullable().optional(),
  code: locationCodeSchema,
  name: z
    .string()
    .trim()
    .min(1, "Tên vị trí không được để trống")
    .max(150, "Tên vị trí tối đa 150 ký tự"),
  sortOrder: z.coerce.number().int().min(0).default(0),
  status: z.string().trim().min(1, "Vui lòng chọn trạng thái"),
  needsVerification: z.boolean().default(false),
});

export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

export const reparentLocationSchema = z.object({
  locationId: z.string().trim().min(1, "Thiếu vị trí cần chuyển"),
  newParentId: z.string().trim().min(1).nullable(),
});

export type ReparentLocationInput = z.infer<typeof reparentLocationSchema>;

export const MAX_BATCH_ROOMS = 200;

export const batchCreateRoomsSchema = z
  .object({
    parentId: z.string().trim().min(1, "Vui lòng chọn tầng / vị trí cha"),
    templateId: z.string().trim().min(1, "Vui lòng chọn mẫu phòng"),
    codePrefix: z
      .string()
      .trim()
      .min(1, "Tiền tố mã phòng không được để trống")
      .max(20, "Tiền tố tối đa 20 ký tự"),
    startNumber: z.coerce.number().int().min(0, "Số bắt đầu >= 0"),
    endNumber: z.coerce.number().int().min(0, "Số kết thúc >= 0"),
    numberPadding: z.coerce.number().int().min(1).max(5).default(2),
    skipExisting: z.boolean().default(false),
    serializedQuantities: z.record(z.string(), z.coerce.number().int().min(0)).default({}),
  })
  .refine((d) => d.endNumber >= d.startNumber, {
    message: "Số kết thúc phải lớn hơn hoặc bằng số bắt đầu",
    path: ["endNumber"],
  })
  .refine((d) => d.endNumber - d.startNumber + 1 <= MAX_BATCH_ROOMS, {
    message: `Mỗi lần chỉ được sinh tối đa ${MAX_BATCH_ROOMS} phòng`,
    path: ["endNumber"],
  });

export type BatchCreateRoomsInput = z.infer<typeof batchCreateRoomsSchema>;

