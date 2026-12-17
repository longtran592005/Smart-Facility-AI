import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/db";

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  trustedOrigins: [
    ...(process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : []),
    ...(process.env.NEXT_PUBLIC_APP_URL ? [process.env.NEXT_PUBLIC_APP_URL] : []),
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
  ],
  emailAndPassword: {
    enabled: true,
    // Tắt tự đăng ký công khai: tài khoản chỉ được tạo bởi quản trị viên hoặc seed
    disableSignUp: true,
    minPasswordLength: 10,
  },
  user: {
    modelName: "User",
    additionalFields: {
      organizationId: {
        type: "string",
        required: true,
        input: false,
      },
      mustChangePassword: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      isActive: {
        type: "boolean",
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },
  session: {
    modelName: "Session",
  },
  account: {
    modelName: "Account",
  },
  verification: {
    modelName: "Verification",
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          // Chặn tạo session mới nếu tài khoản đã bị vô hiệu hóa (is_active = false)
          const dbUser = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { isActive: true },
          });
          if (!dbUser || !dbUser.isActive) {
            return false;
          }
          return { data: session };
        },
      },
    },
  },
  plugins: [nextCookies()],
});
