"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import type { ScopeOption } from "@/components/layout/scope-selector";
import { setSelectedScopeAction } from "@/modules/auth/actions";

interface AppShellProps {
  children: ReactNode;
  scopeOptions?: ScopeOption[];
  selectedScopeId?: string;
  userName?: string;
}

export function AppShell({
  children,
  scopeOptions = [],
  selectedScopeId = "all",
  userName,
}: AppShellProps) {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [, startTransition] = useTransition();

  function handleScopeChange(nextId: string) {
    startTransition(async () => {
      await setSelectedScopeAction(nextId);
      router.refresh();
    });
  }

  return (
    <div className="flex min-h-screen w-full bg-background text-foreground">
      <aside className="hidden w-64 shrink-0 md:block">
        <div className="sticky top-0 h-screen">
          <Sidebar />
        </div>
      </aside>

      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-72 max-w-[85vw]">
            <Sidebar onCloseMobile={() => setMobileMenuOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          scopeOptions={scopeOptions}
          selectedScopeId={selectedScopeId}
          onScopeChange={handleScopeChange}
          userName={userName}
        />
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
