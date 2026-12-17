import { z } from "zod";

/**
 * Schema kiểm tra thông tin đăng nhập (sẽ hoàn thiện đầy đủ ở Bước 3).
 */
export const loginInputSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
});

export type LoginInput = z.infer<typeof loginInputSchema>;
