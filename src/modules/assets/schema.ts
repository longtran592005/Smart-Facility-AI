import { z } from "zod";

/**
 * Schema kiểm tra mã tài sản độc lập với tên phòng.
 */
export const assetCodeSchema = z
  .string()
  .trim()
  .min(1, "Mã tài sản không được để trống")
  .max(64, "Mã tài sản tối đa 64 ký tự");
