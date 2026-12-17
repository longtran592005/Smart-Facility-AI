"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Monitor, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { batchCreateAssetsAction, type BatchAssetsActionState } from "../actions";

interface AssetListItem {
  id: string;
  assetCode: string;
  name: string;
  status: string;
  category: { id: string; code: string; name: string };
  location: { id: string; code: string; name: string };
}

interface AssetsManagerProps {
  items: AssetListItem[];
  total: number;
  page: number;
  totalPages: number;
  locations: Array<{ id: string; code: string; name: string }>;
  categories: Array<{ id: string; code: string; name: string; codePattern: string | null }>;
  statuses: Array<{ id: string; code: string; name: string }>;
  filters: {
    locationId: string;
    categoryId: string;
    status: string;
    search: string;
  };
  canManage: boolean;
}

const initialBatchState: BatchAssetsActionState = {};

export function AssetsManager({
  items,
  total,
  page,
  totalPages,
  locations,
  categories,
  statuses,
  filters,
  canManage,
}: AssetsManagerProps) {
  const t = useTranslations("assets");
  const tCommon = useTranslations("common");
  const [showBatch, setShowBatch] = useState(false);
  const [batchState, batchAction, batching] = useActionState(
    batchCreateAssetsAction,
    initialBatchState
  );

  const statusMap = new Map(statuses.map((s) => [s.code, s.name]));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <Monitor className="h-5 w-5 text-primary" />
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>

        {canManage ? (
          <Button type="button" onClick={() => setShowBatch((v) => !v)}>
            <Plus className="h-4 w-4" />
            {t("batchButton")}
          </Button>
        ) : null}
      </div>

      {showBatch && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("batchTitle")}</CardTitle>
            <CardDescription>{t("batchSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={batchAction} className="space-y-4">
              {batchState.error ? (
                <p className="text-sm text-destructive">{batchState.error}</p>
              ) : null}
              {batchState.result ? (
                <p className="text-sm text-emerald-700">
                  {t("batchResultSummary", {
                    created: batchState.result.createdCount,
                    skipped: batchState.result.skippedCodes.length,
                  })}
                </p>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("fields.location")}</label>
                  <select
                    name="locationId"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} — {l.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("fields.category")}</label>
                  <select
                    name="categoryId"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.codePattern ?? c.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("fields.codePrefix")}</label>
                  <input
                    name="codePrefix"
                    placeholder="F209-M"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("fields.namePrefix")}</label>
                  <input
                    name="namePrefix"
                    placeholder="Máy tính"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{t("fields.startNumber")}</label>
                    <input
                      name="startNumber"
                      type="number"
                      defaultValue={1}
                      min={1}
                      required
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{t("fields.endNumber")}</label>
                    <input
                      name="endNumber"
                      type="number"
                      defaultValue={120}
                      min={1}
                      required
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{t("fields.padding")}</label>
                    <input
                      name="numberPadding"
                      type="number"
                      defaultValue={1}
                      min={1}
                      max={4}
                      required
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">{t("fields.status")}</label>
                  <select
                    name="status"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {statuses.map((s) => (
                      <option key={s.id} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="skipExisting" />
                {t("skipExistingLabel")}
              </label>

              {batchState.preview ? (
                <div className="space-y-2 rounded-md border border-border bg-secondary/40 p-3 text-xs">
                  <p className="font-semibold">
                    {t("previewSummary", {
                      total: batchState.preview.totalRequested,
                      toCreate: batchState.preview.toCreateCount,
                      dups: batchState.preview.duplicateCodes.length,
                    })}
                  </p>
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                    {batchState.preview.items.slice(0, 60).map((item) => (
                      <Badge
                        key={item.assetCode}
                        variant={item.exists ? "outline" : "secondary"}
                        className={item.exists ? "border-amber-500 text-amber-700" : ""}
                      >
                        {item.assetCode}
                      </Badge>
                    ))}
                    {batchState.preview.items.length > 60 ? (
                      <span className="text-muted-foreground">
                        +{batchState.preview.items.length - 60}...
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" name="intent" value="preview" variant="outline" disabled={batching}>
                  {t("previewButton")}
                </Button>
                <Button type="submit" name="intent" value="create" disabled={batching}>
                  {t("confirmButton")}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowBatch(false)}>
                  {tCommon("close")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="p-3">
          <form method="GET" className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                name="search"
                defaultValue={filters.search}
                placeholder={t("searchPlaceholder")}
                className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm"
              />
            </div>

            <select
              name="locationId"
              defaultValue={filters.locationId}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">{t("allLocations")}</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.name}
                </option>
              ))}
            </select>

            <select
              name="categoryId"
              defaultValue={filters.categoryId}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">{t("allCategories")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <select
                name="status"
                defaultValue={filters.status}
                className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">{t("allStatuses")}</option>
                {statuses.map((s) => (
                  <option key={s.id} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button type="submit" size="sm">
                {t("filterButton")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {t("totalSummary", { total, page, totalPages })}
        </p>

        {items.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              {t("empty")}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {items.map((item) => (
              <Card key={item.id}>
                <CardContent className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-primary">
                      {item.assetCode}
                    </p>
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.category.name} • {item.location.code} ({item.location.name})
                    </p>
                  </div>
                  <Badge variant="outline">{statusMap.get(item.status) ?? item.status}</Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {totalPages > 1 ? (
          <div className="flex items-center justify-end gap-2 pt-2">
            {page > 1 ? (
              <a
                href={`?page=${page - 1}&search=${encodeURIComponent(filters.search)}&locationId=${filters.locationId}&categoryId=${filters.categoryId}&status=${filters.status}`}
                className="inline-flex h-8 items-center rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
              >
                {t("prevPage")}
              </a>
            ) : null}
            {page < totalPages ? (
              <a
                href={`?page=${page + 1}&search=${encodeURIComponent(filters.search)}&locationId=${filters.locationId}&categoryId=${filters.categoryId}&status=${filters.status}`}
                className="inline-flex h-8 items-center rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
              >
                {t("nextPage")}
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
