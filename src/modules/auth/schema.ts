import { z } from "zod";

export const loginInputSchema = z.object({
  email: z.string().trim().email("Email không hợp lệ"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});

export type LoginInput = z.infer<typeof loginInputSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại"),
    newPassword: z
      .string()
      .min(10, "Mật khẩu mới tối thiểu 10 ký tự")
      .max(128, "Mật khẩu mới tối đa 128 ký tự"),
    confirmPassword: z.string().min(1, "Vui lòng xác nhận mật khẩu mới"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Xác nhận mật khẩu không khớp",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Mật khẩu mới phải khác mật khẩu hiện tại",
    path: ["newPassword"],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Mã vai trò tối thiểu 2 ký tự")
    .max(50, "Mã vai trò tối đa 50 ký tự")
    .regex(/^[A-Z0-9_]+$/, "Mã vai trò chỉ gồm chữ in hoa, số và dấu gạch dưới"),
  name: z
    .string()
    .trim()
    .min(1, "Tên vai trò không được để trống")
    .max(120, "Tên vai trò tối đa 120 ký tự"),
  description: z.string().trim().max(300).nullable().optional(),
  permissionCodes: z.array(z.string().trim().min(1)).default([]),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRolePermissionsSchema = z.object({
  roleId: z.string().trim().min(1, "Thiếu mã vai trò"),
  name: z
    .string()
    .trim()
    .min(1, "Tên vai trò không được để trống")
    .max(120, "Tên vai trò tối đa 120 ký tự"),
  description: z.string().trim().max(300).nullable().optional(),
  permissionCodes: z.array(z.string().trim().min(1)).default([]),
});

export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;

export const createManagedUserSchema = z.object({
  email: z.string().trim().email("Email không hợp lệ"),
  name: z
    .string()
    .trim()
    .min(1, "Họ tên không được để trống")
    .max(120, "Họ tên tối đa 120 ký tự"),
  temporaryPassword: z
    .string()
    .min(10, "Mật khẩu tạm tối thiểu 10 ký tự")
    .max(128, "Mật khẩu tạm tối đa 128 ký tự"),
});

export type CreateManagedUserInput = z.infer<typeof createManagedUserSchema>;

export const assignUserScopeSchema = z.object({
  userId: z.string().trim().min(1, "Vui lòng chọn người dùng"),
  roleId: z.string().trim().min(1, "Vui lòng chọn vai trò"),
  locationId: z.string().trim().min(1).nullable(),
});

export type AssignUserScopeInput = z.infer<typeof assignUserScopeSchema>;

