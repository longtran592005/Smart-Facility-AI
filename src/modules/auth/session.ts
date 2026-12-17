import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  organizationId: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

/**
 * Đọc session từ Better Auth và đối chiếu trạng thái mới nhất từ PostgreSQL.
 * Tài khoản isActive = false bị từ chối ngay cả khi cookie session cũ còn hạn.
 */
export async function getServerSessionUser(): Promise<AuthenticatedUser | null> {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user?.id) {
    return null;
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      organizationId: true,
      isActive: true,
      mustChangePassword: true,
    },
  });

  if (!dbUser || !dbUser.isActive) {
    return null;
  }

  return dbUser;
}

/**
 * Bắt buộc người dùng đã đăng nhập và đang hoạt động.
 * Nếu mustChangePassword = true và không ở trang đổi mật khẩu, chuyển hướng ngay tại server.
 */
export async function requireAuthenticatedUser(options?: {
  allowMustChangePassword?: boolean;
}): Promise<AuthenticatedUser> {
  const user = await getServerSessionUser();
  if (!user) {
    redirect("/login");
  }

  if (user.mustChangePassword && !options?.allowMustChangePassword) {
    redirect("/settings/password");
  }

  return user;
}
