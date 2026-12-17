"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";

export interface ScopeOption {
  id: string;
  label: string;
}

interface ScopeSelectorProps {
  options?: ScopeOption[];
  selectedId?: string;
  onChange?: (id: string) => void;
}

export function ScopeSelector({ options = [], selectedId = "all", onChange }: ScopeSelectorProps) {
  const t = useTranslations("topbar");

  return (
    <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2.5 py-1.5 text-xs sm:text-sm">
      <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="hidden shrink-0 text-muted-foreground sm:inline">{t("viewingScope")}</span>
      <select
        aria-label={t("viewingScope")}
        value={selectedId}
        onChange={(e) => onChange?.(e.target.value)}
        className="min-w-0 max-w-[155px] truncate bg-transparent font-medium text-foreground focus:outline-none sm:max-w-[240px]"
      >
        <option value="all">
          {options.length > 0 ? t("allScope") : t("noScope")}
        </option>
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
