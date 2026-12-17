"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Building2,
  CalendarDays,
  CalendarPlus,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FolderTree,
  LayoutDashboard,
  Layers,
  Monitor,
  QrCode,
  ScanLine,
  ShieldCheck,
  Users,
  Boxes,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface SidebarProps {
  onCloseMobile?: () => void;
}

export function Sidebar({ onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const t = useTranslations();

  const navGroups = [
    {
      title: null,
      items: [{ href: "/", label: t("nav.overview"), icon: LayoutDashboard }],
    },
    {
      title: t("nav.catalog"),
      items: [
        { href: "/locations", label: t("nav.locations"), icon: FolderTree },
        { href: "/assets", label: t("nav.assets"), icon: Monitor },
        { href: "/faults", label: t("nav.faults"), icon: Wrench },
        { href: "/tickets", label: t("nav.tickets"), icon: ClipboardList },
        { href: "/allocations", label: t("nav.allocations"), icon: CalendarDays },
        { href: "/allocations/requests", label: t("nav.roomRequests"), icon: CalendarPlus },
        { href: "/imports", label: t("nav.imports"), icon: FileSpreadsheet },
        { href: "/inventory", label: t("nav.inventory"), icon: ClipboardCheck },
        { href: "/qr", label: t("nav.qrPrint"), icon: QrCode },
        { href: "/scan", label: t("nav.scan"), icon: ScanLine },
        { href: "/catalog", label: t("nav.catalogConfig"), icon: Layers },
        { href: "/catalog/room-templates", label: t("nav.roomTemplates"), icon: Layers },
        { href: "/catalog/asset-categories", label: t("nav.assetCategories"), icon: Boxes },
        { href: "/catalog/suppliers", label: t("nav.suppliers"), icon: Building2 },
        { href: "/catalog/parties", label: t("nav.parties"), icon: Users },
        { href: "/catalog/class-periods", label: t("nav.classPeriods"), icon: Clock },
        { href: "/catalog/purposes", label: t("nav.purposes"), icon: Layers },
      ],
    },
    {
      title: t("nav.access"),
      items: [
        { href: "/access/roles", label: t("nav.roles"), icon: ShieldCheck },
        { href: "/access/users", label: t("nav.users"), icon: Users },
      ],
    },
  ];

  return (
    <div className="flex h-full flex-col border-r border-border bg-card">
      <div className="flex h-14 items-center justify-between border-b border-border px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold text-foreground" onClick={onCloseMobile}>
          <Building2 className="h-5 w-5 text-primary" />
          <span className="truncate text-sm sm:text-base">{t("app.name")}</span>
        </Link>
        {onCloseMobile ? (
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={onCloseMobile}
            aria-label={t("nav.closeMenu")}
          >
            <X className="h-5 w-5" />
          </Button>
        ) : null}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group, idx) => (
          <div key={idx} className="space-y-1">
            {group.title ? (
              <p className="px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </p>
            ) : null}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onCloseMobile}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-border p-3 text-xs text-muted-foreground">
        <p className="truncate font-medium text-foreground">{t("app.university")}</p>
        <p className="truncate">{t("app.subtitle")}</p>
      </div>
    </div>
  );
}
