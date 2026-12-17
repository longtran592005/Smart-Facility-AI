"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Boxes, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { saveAssetCategoryAction, type AssetCategoryActionState } from "../actions";
import type { AttributeField } from "../schema";

interface AssetCategoryRow {
  id: string;
  code: string;
  name: string;
  shortCode: string | null;
  trackingMode: "SERIALIZED" | "BULK";
  codePattern: string | null;
  attributeSchema: unknown;
  isActive: boolean;
}

interface AssetCategoryManagerProps {
  categories: AssetCategoryRow[];
  canManage: boolean;
}

const initialState: AssetCategoryActionState = {};

function parseFields(raw: unknown): AttributeField[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      key: typeof item.key === "string" ? item.key : "",
      label: typeof item.label === "string" ? item.label : "",
      type:
        item.type === "number" || item.type === "date" || item.type === "select"
          ? item.type
          : "text",
      required: Boolean(item.required),
      options: Array.isArray(item.options)
        ? item.options.filter((o): o is string => typeof o === "string")
        : undefined,
    }));
}

export function AssetCategoryManager({ categories, canManage }: AssetCategoryManagerProps) {
  const t = useTranslations("assetCategories");
  const tCommon = useTranslations("common");

  const [editing, setEditing] = useState<AssetCategoryRow | null>(null);
  const [fields, setFields] = useState<AttributeField[]>([]);
  const [state, formAction, pending] = useActionState(saveAssetCategoryAction, initialState);

  function startEdit(cat: AssetCategoryRow | null) {
    setEditing(cat);
    setFields(cat ? parseFields(cat.attributeSchema) : []);
  }

  function addField() {
    setFields((prev) => [
      ...prev,
      { key: `field_${prev.length + 1}`, label: "", type: "text", required: false },
    ]);
  }

  function updateField(index: number, patch: Partial<AttributeField>) {
    setFields((prev) => prev.map((f, idx) => (idx === index ? { ...f, ...patch } : f)));
  }

  function removeField(index: number) {
    setFields((prev) => prev.filter((_, idx) => idx !== index));
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
          <Boxes className="h-5 w-5 text-primary" />
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {editing ? `${tCommon("edit")}: ${editing.code}` : t("createTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              key={editing?.id ?? "new-cat"}
              action={formAction}
              className="space-y-4"
            >
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <input type="hidden" name="attributeSchemaJson" value={JSON.stringify(fields)} />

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
                  name="trackingMode"
                  defaultValue={editing?.trackingMode ?? "SERIALIZED"}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="SERIALIZED">{t("modes.SERIALIZED")}</option>
                  <option value="BULK">{t("modes.BULK")}</option>
                </select>
                <input
                  name="codePattern"
                  defaultValue={editing?.codePattern ?? ""}
                  placeholder={t("fields.codePattern")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="shortCode"
                  defaultValue={editing?.shortCode ?? ""}
                  placeholder={t("fields.shortCode")}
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
                  <p className="text-sm font-semibold">{t("schemaEditorTitle")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={addField}>
                    <Plus className="h-3.5 w-3.5" />
                    {t("addField")}
                  </Button>
                </div>

                {fields.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("noFields")}</p>
                ) : (
                  <div className="space-y-2">
                    {fields.map((field, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 rounded border border-border p-2 sm:grid-cols-12 sm:items-center"
                      >
                        <input
                          value={field.key}
                          onChange={(e) => updateField(idx, { key: e.target.value })}
                          placeholder={t("fieldKey")}
                          className="h-8 rounded border border-input px-2 text-xs sm:col-span-3"
                        />
                        <input
                          value={field.label}
                          onChange={(e) => updateField(idx, { label: e.target.value })}
                          placeholder={t("fieldLabel")}
                          className="h-8 rounded border border-input px-2 text-xs sm:col-span-3"
                        />
                        <select
                          value={field.type}
                          onChange={(e) =>
                            updateField(idx, {
                              type: e.target.value as AttributeField["type"],
                            })
                          }
                          className="h-8 rounded border border-input px-2 text-xs sm:col-span-2"
                        >
                          <option value="text">{t("fieldTypes.text")}</option>
                          <option value="number">{t("fieldTypes.number")}</option>
                          <option value="date">{t("fieldTypes.date")}</option>
                          <option value="select">{t("fieldTypes.select")}</option>
                        </select>
                        <label className="flex items-center gap-1 text-xs sm:col-span-3">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) => updateField(idx, { required: e.target.checked })}
                          />
                          {t("fieldRequired")}
                        </label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeField(idx)}
                          aria-label={tCommon("delete")}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                        {field.type === "select" ? (
                          <input
                            value={(field.options ?? []).join(", ")}
                            onChange={(e) =>
                              updateField(idx, {
                                options: e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder={t("fieldOptions")}
                            className="h-8 rounded border border-input px-2 text-xs sm:col-span-12"
                          />
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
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

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {categories.map((cat) => {
          const schemaFields = parseFields(cat.attributeSchema);
          return (
            <Card key={cat.id}>
              <CardContent className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{cat.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {cat.code} • {t(`modes.${cat.trackingMode}`)} • {schemaFields.length}{" "}
                    {t("fieldCountUnit")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={cat.isActive ? "default" : "outline"}>
                    {cat.isActive ? tCommon("active") : tCommon("inactive")}
                  </Badge>
                  {canManage ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => startEdit(cat)}
                    >
                      {tCommon("edit")}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
