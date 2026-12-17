import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePasswordSchema } from "../schema";

const mockChangePassword = vi.fn();
const mockUserUpdate = vi.fn();
const mockGetServerSessionUser = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      changePassword: (...args: unknown[]) => mockChangePassword(...args),
      signInEmail: vi.fn(),
      signOut: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      update: (...args: unknown[]) => mockUserUpdate(...args),
    },
  },
}));

vi.mock("../session", () => ({
  getServerSessionUser: () => mockGetServerSessionUser(),
}));

import { changePasswordAction } from "../actions";

describe("Đổi mật khẩu (changePasswordSchema & changePasswordAction)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("từ chối mật khẩu mới ngắn hơn 10 ký tự", () => {
    const res = changePasswordSchema.safeParse({
      currentPassword: "OldPassword123!",
      newPassword: "Short123!",
      confirmPassword: "Short123!",
    });
    expect(res.success).toBe(false);
  });

  it("từ chối mật khẩu mới trùng với mật khẩu hiện tại", () => {
    const res = changePasswordSchema.safeParse({
      currentPassword: "SamePassword123!",
      newPassword: "SamePassword123!",
      confirmPassword: "SamePassword123!",
    });
    expect(res.success).toBe(false);
  });

  it("đổi mật khẩu thành công: thu hồi các session khác và xóa cờ mustChangePassword", async () => {
    mockGetServerSessionUser.mockResolvedValue({
      id: "user_1",
      email: "admin@tbu.edu.vn",
      name: "Admin",
      organizationId: "org_1",
      isActive: true,
      mustChangePassword: true,
    });
    mockChangePassword.mockResolvedValue({});
    mockUserUpdate.mockResolvedValue({ id: "user_1", mustChangePassword: false });

    const formData = new FormData();
    formData.set("currentPassword", "OldPassword123!");
    formData.set("newPassword", "NewStrongPass123!");
    formData.set("confirmPassword", "NewStrongPass123!");

    await expect(changePasswordAction({}, formData)).rejects.toThrow("REDIRECT:/");

    expect(mockChangePassword).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          currentPassword: "OldPassword123!",
          newPassword: "NewStrongPass123!",
          revokeOtherSessions: true,
        },
      })
    );
    expect(mockUserUpdate).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { mustChangePassword: false },
    });
  });
});
