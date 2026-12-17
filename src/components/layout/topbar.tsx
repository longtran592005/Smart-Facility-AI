"use client";

import { Menu, UserCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ScopeSelector, type ScopeOption } from "@/components/layout/scope-selector";

interface TopbarProps {
  onOpenMobileMenu: () => void;
  scopeOptions?: ScopeOption[];
  selectedScopeId?: string;
  onScopeChange?: (id: string) => void;
}

export function Topbar({
  onOpenMobileMenu,
  scopeOptions,
  selectedScopeId,
  onScopeChange,
}: TopbarProps) {
  const t = useTranslations();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 md:hidden"
          onClick={onOpenMobileMenu}
          aria-label={t("nav.openMenu")}
        >
          <Menu className="h-5 w-5" />
        </Button>

        <ScopeSelector
          options={scopeOptions}
          selectedId={selectedScopeId}
          onChange={onScopeChange}
        />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" size="sm" className="gap-1.5 px-2.5">
          <UserCircle2 className="h-4 w-4" />
          <span className="hidden sm:inline">{t("topbar.account")}</span>
        </Button>
      </div>
    </header>
  );
}
