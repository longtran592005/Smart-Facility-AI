import { z } from "zod";

/**
 * Schema kiểm tra mã vị trí hợp lệ.
 */
export const locationCodeSchema = z
  .string()
  .trim()
  .min(1, "Mã vị trí không được để trống")
  .max(50, "Mã vị trí tối đa 50 ký tự");
