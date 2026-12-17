"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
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
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [, startTransition] = useTransition();

  // Đưa vùng nội dung về đầu trang khi chuyển route để tránh bị lệch vị trí cuộn
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  function handleScopeChange(nextId: string) {
    startTransition(async () => {
      await setSelectedScopeAction(nextId);
      router.refresh();
    });
  }

  return (
    <div className="flex min-h-screen w-full bg-background text-foreground md:h-screen md:overflow-hidden">
      <aside className="hidden w-64 shrink-0 md:block md:h-full">
        <Sidebar />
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

      <div className="flex min-w-0 flex-1 flex-col md:h-full md:overflow-hidden">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          scopeOptions={scopeOptions}
          selectedScopeId={selectedScopeId}
          onScopeChange={handleScopeChange}
          userName={userName}
        />
        <main
          ref={mainRef}
          className="flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 md:px-8 md:py-7"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
