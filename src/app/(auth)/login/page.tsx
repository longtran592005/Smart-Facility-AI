import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerSessionUser } from "@/modules/auth/session";
import { LoginForm } from "@/modules/auth/ui/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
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
