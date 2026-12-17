import { requireAuthenticatedUser } from "@/modules/auth/session";
import { ChangePasswordForm } from "@/modules/auth/ui/change-password-form";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await requireAuthenticatedUser({ allowMustChangePassword: true });

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <ChangePasswordForm mustChangePassword={user.mustChangePassword} />
    </main>
  );
}
