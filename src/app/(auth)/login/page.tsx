import { redirect } from "next/navigation";
import { getServerSessionUser } from "@/modules/auth/session";
import { LoginForm } from "@/modules/auth/ui/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getServerSessionUser();
  if (user) {
    redirect(user.mustChangePassword ? "/settings/password" : "/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <LoginForm />
    </main>
  );
}
