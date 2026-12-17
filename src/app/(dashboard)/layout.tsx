import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { checkRequiredRuntimeEnv } from "@/lib/env";
import { resolveSelectedScopeLocation } from "@/modules/auth/scope-cookie";
import { requireAuthenticatedUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const envCheck = checkRequiredRuntimeEnv();
  if (!envCheck.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-lg border border-destructive/40 bg-card p-6 text-sm shadow-sm">
          <h1 className="text-base font-semibold text-destructive">Thiếu cấu hình môi trường</h1>
          <p className="mt-2 text-muted-foreground">
            Vui lòng khai báo đầy đủ các biến môi trường sau trên máy chủ:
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

  const user = await requireAuthenticatedUser();
  const resolvedScope = await resolveSelectedScopeLocation(user);

  const scopeOptions = resolvedScope.accessibleLocations.map((loc) => ({
    id: loc.id,
    label: `${loc.code} — ${loc.name}`,
  }));

  return (
    <AppShell
      scopeOptions={scopeOptions}
      selectedScopeId={resolvedScope.selectedLocationId}
      userName={user.name}
    >
      {children}
    </AppShell>
  );
}
