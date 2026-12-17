"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { changePasswordSchema, loginInputSchema } from "./schema";
import { SCOPE_COOKIE_NAME } from "./scope-cookie";
import { getAccessibleLocationsForSelector } from "./service";
import { getServerSessionUser } from "./session";

export interface AuthActionState {
  error?: string;
}

export async function loginAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = loginInputSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu đăng nhập không hợp lệ" };
  }

  const targetUser = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, isActive: true, mustChangePassword: true },
  });

  if (targetUser && !targetUser.isActive) {
    return { error: "Tài khoản đã bị vô hiệu hóa, không thể đăng nhập." };
  }

  try {
    await auth.api.signInEmail({
      body: {
        email: parsed.data.email,
        password: parsed.data.password,
      },
      headers: await headers(),
    });
  } catch {
    return { error: "Email hoặc mật khẩu không đúng." };
  }

  if (targetUser?.mustChangePassword) {
    redirect("/settings/password");
  }

  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await auth.api.signOut({
    headers: await headers(),
  });
  redirect("/login");
}

export async function changePasswordAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const sessionUser = await getServerSessionUser();
  if (!sessionUser) {
    redirect("/login");
  }

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu đổi mật khẩu không hợp lệ" };
  }

  try {
    await auth.api.changePassword({
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: true,
      },
      headers: await headers(),
    });
  } catch {
    return { error: "Mật khẩu hiện tại không đúng hoặc không thể đổi mật khẩu." };
  }

  await prisma.user.update({
    where: { id: sessionUser.id },
    data: { mustChangePassword: false },
  });

  redirect("/");
}

/**
 * Cập nhật cookie phạm vi đang xem trên Topbar (kiểm tra hợp lệ ở server).
 */
export async function setSelectedScopeAction(locationId: string): Promise<void> {
  const sessionUser = await getServerSessionUser();
  if (!sessionUser) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  if (!locationId || locationId === "all") {
    cookieStore.set(SCOPE_COOKIE_NAME, "all", { path: "/", sameSite: "lax" });
    revalidatePath("/", "layout");
    return;
  }

  const accessible = await getAccessibleLocationsForSelector(sessionUser);
  const valid = accessible.some((loc) => loc.id === locationId);
  cookieStore.set(SCOPE_COOKIE_NAME, valid ? locationId : "all", {
    path: "/",
    sameSite: "lax",
  });
  revalidatePath("/", "layout");
}
