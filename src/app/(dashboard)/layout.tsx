import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { getAccessibleLocationsForSelector } from "@/modules/auth/service";
import { requireAuthenticatedUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireAuthenticatedUser();
  const locations = await getAccessibleLocationsForSelector(user);

  const scopeOptions = locations.map((loc) => ({
    id: loc.id,
    label: `${loc.code} — ${loc.name}`,
  }));

  return (
    <AppShell scopeOptions={scopeOptions} userName={user.name}>
      {children}
    </AppShell>
  );
}
