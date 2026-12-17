"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Layers, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { saveRoomTemplateAction, type CatalogActionState } from "../actions";

interface RoomTemplateItemRow {
  id: string;
  categoryId: string;
  defaultQuantity: number;
  isEstimated: boolean;
  category: { id: string; code: string; name: string; trackingMode: "SERIALIZED" | "BULK" };
}

interface RoomTemplateRow {
  id: string;
  roomTypeId: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  roomType: { id: string; code: string; name: string };
  items: RoomTemplateItemRow[];
}

interface RoomTemplatesManagerProps {
  templates: RoomTemplateRow[];
  roomTypes: Array<{ id: string; code: string; name: string }>;
  assetCategories: Array<{
    id: string;
    code: string;
    name: string;
    trackingMode: "SERIALIZED" | "BULK";
  }>;
  canManage: boolean;
}

interface DraftItem {
  categoryId: string;
  defaultQuantity: number;
  isEstimated: boolean;
}

const initialState: CatalogActionState = {};

export function RoomTemplatesManager({
  templates,
  roomTypes,
  assetCategories,
  canManage,
}: RoomTemplatesManagerProps) {
  const t = useTranslations("roomTemplates");
  const tCommon = useTranslations("common");

  const [editing, setEditing] = useState<RoomTemplateRow | null>(null);
  const [items, setItems] = useState<DraftItem[]>(() =>
    assetCategories[0]
      ? [{ categoryId: assetCategories[0].id, defaultQuantity: 1, isEstimated: true }]
      : []
  );
  const [state, formAction, pending] = useActionState(saveRoomTemplateAction, initialState);

  function startEdit(tpl: RoomTemplateRow | null) {
    setEditing(tpl);
    if (tpl) {
      setItems(
        tpl.items.map((i) => ({
          categoryId: i.categoryId,
          defaultQuantity: i.defaultQuantity,
          isEstimated: i.isEstimated,
        }))
      );
    } else {
      setItems(
        assetCategories[0]
          ? [{ categoryId: assetCategories[0].id, defaultQuantity: 1, isEstimated: true }]
          : []
      );
    }
  }

  function addItem() {
    const used = new Set(items.map((i) => i.categoryId));
    const nextCat = assetCategories.find((c) => !used.has(c.id)) ?? assetCategories[0];
    if (!nextCat) return;
    setItems((prev) => [
      ...prev,
      { categoryId: nextCat.id, defaultQuantity: 1, isEstimated: true },
    ]);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
          <Layers className="h-5 w-5 text-primary" />
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <Card>
        <CardContent className="space-y-1 p-3 text-xs text-muted-foreground">
          <p>• {t("serializedHint")}</p>
          <p>• {t("bulkHint")}</p>
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {editing ? `${tCommon("edit")}: ${editing.code}` : t("createTitle")}
            </CardTitle>
            <CardDescription>{t("formSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form key={editing?.id ?? "new-tpl"} action={formAction} className="space-y-4">
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <input type="hidden" name="itemsJson" value={JSON.stringify(items)} />

              {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
              {state.ok ? <p className="text-sm text-emerald-700">{tCommon("saved")}</p> : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  name="code"
                  defaultValue={editing?.code ?? ""}
                  placeholder={t("fields.code")}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="name"
                  defaultValue={editing?.name ?? ""}
                  placeholder={t("fields.name")}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <select
                  name="roomTypeId"
                  defaultValue={editing?.roomTypeId ?? roomTypes[0]?.id ?? ""}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
                <input
                  name="description"
                  defaultValue={editing?.description ?? ""}
                  placeholder={t("fields.description")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="isActive"
                  defaultChecked={editing ? editing.isActive : true}
                />
                {tCommon("active")}
              </label>

              <div className="space-y-2 rounded-md border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{t("itemsTitle")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={addItem}>
                    <Plus className="h-3.5 w-3.5" />
                    {t("addItem")}
                  </Button>
                </div>

                <div className="space-y-2">
                  {items.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded border border-border p-2 sm:grid-cols-12 sm:items-center"
                    >
                      <select
                        value={item.categoryId}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, categoryId: e.target.value } : x
                            )
                          )
                        }
                        className="h-8 rounded border border-input px-2 text-xs sm:col-span-5"
                      >
                        {assetCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.trackingMode})
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        value={item.defaultQuantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, defaultQuantity: Math.max(1, Number(e.target.value) || 1) }
                                : x
                            )
                          )
                        }
                        className="h-8 rounded border border-input px-2 text-xs sm:col-span-2"
                      />

                      <label className="flex items-center gap-1 text-xs sm:col-span-4">
                        <input
                          type="checkbox"
                          checked={item.isEstimated}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, isEstimated: e.target.checked } : x
                              )
                            )
                          }
                        />
                        {t("estimatedLabel")}
                      </label>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={tCommon("delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={pending}>
                  {tCommon("save")}
                </Button>
                {editing ? (
                  <Button type="button" variant="outline" onClick={() => startEdit(null)}>
                    {tCommon("cancel")}
                  </Button>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-3">
        {templates.map((tpl) => (
          <Card key={tpl.id}>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">{tpl.name}</CardTitle>
                  <Badge variant="secondary">{tpl.roomType.name}</Badge>
                  <Badge variant={tpl.isActive ? "default" : "outline"}>
                    {tpl.isActive ? tCommon("active") : tCommon("inactive")}
                  </Badge>
                </div>
                <CardDescription className="font-mono text-xs">{tpl.code}</CardDescription>
              </div>
              {canManage ? (
                <Button type="button" variant="outline" size="sm" onClick={() => startEdit(tpl)}>
                  {tCommon("edit")}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {tpl.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{item.category.name}</span>{" "}
                      <span className="text-muted-foreground">({item.category.trackingMode})</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-semibold">×{item.defaultQuantity}</span>
                      {item.isEstimated ? (
                        <Badge variant="outline" className="border-amber-500 text-amber-700 text-[10px]">
                          {t("estimatedBadge")}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
