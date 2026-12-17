import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkRequiredRuntimeEnv } from "@/lib/env";
import { getServerSessionUser } from "@/modules/auth/session";
import { LoginForm } from "@/modules/auth/ui/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const envCheck = checkRequiredRuntimeEnv();
  if (!envCheck.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-lg border border-destructive/40 bg-card p-6 text-sm shadow-sm">
          <h1 className="text-base font-semibold text-destructive">Thiếu cấu hình môi trường</h1>
          <p className="mt-2 text-muted-foreground">
            Vui lòng khai báo đầy đủ các biến môi trường sau trước khi sử dụng hệ thống:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 font-mono text-xs text-foreground">
            {envCheck.missing.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  const cookieStore = await cookies();
  const hasSessionCookie =
    cookieStore.has("better-auth.session_token") ||
    cookieStore.has("__Secure-better-auth.session_token");

  if (hasSessionCookie) {
    const user = await getServerSessionUser();
    if (user) {
      redirect(user.mustChangePassword ? "/settings/password" : "/");
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <LoginForm />
    </main>
  );
}
