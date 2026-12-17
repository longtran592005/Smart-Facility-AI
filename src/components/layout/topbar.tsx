"use client";

import Link from "next/link";
import { KeyRound, LogOut, Menu } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ScopeSelector, type ScopeOption } from "@/components/layout/scope-selector";
import { logoutAction } from "@/modules/auth/actions";
import { NotificationBell } from "@/modules/notifications/ui/notification-bell";

interface TopbarProps {
  onOpenMobileMenu: () => void;
  scopeOptions?: ScopeOption[];
  selectedScopeId?: string;
  onScopeChange?: (id: string) => void;
  userName?: string;
}

export function Topbar({
  onOpenMobileMenu,
  scopeOptions,
  selectedScopeId,
  onScopeChange,
  userName,
}: TopbarProps) {
  const t = useTranslations();

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-4 sm:px-6">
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

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {userName ? (
          <span className="hidden max-w-[140px] truncate text-xs font-medium text-muted-foreground sm:inline">
            {userName}
          </span>
        ) : null}

        <NotificationBell />

        <Link
          href="/settings/password"
          title={t("topbar.changePassword")}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-card px-2.5 text-xs font-medium hover:bg-accent"
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("topbar.changePassword")}</span>
        </Link>

        <form action={logoutAction}>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className="gap-1.5 px-2.5"
            title={t("topbar.logout")}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t("topbar.logout")}</span>
          </Button>
        </form>
      </div>
    </header>
  );
}
