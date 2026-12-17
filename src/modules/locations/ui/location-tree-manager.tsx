"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderTree,
  MoveRight,
  Pencil,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createLocationAction,
  reparentLocationAction,
  toggleLocationHiddenAction,
  updateLocationAction,
  type LocationActionState,
} from "../actions";

export interface LocationNodeItem {
  id: string;
  parentId: string | null;
  path: string;
  code: string;
  name: string;
  sortOrder: number;
  status: string;
  needsVerification: boolean;
  typeId: string;
  roomTypeId: string | null;
  locationType: { id: string; code: string; name: string; levelOrder: number };
  roomType: { id: string; code: string; name: string } | null;
}

interface LocationTreeManagerProps {
  locations: LocationNodeItem[];
  locationTypes: Array<{ id: string; code: string; name: string; levelOrder: number }>;
  roomTypes: Array<{ id: string; code: string; name: string }>;
  statuses: Array<{ id: string; code: string; name: string; hidesFromScope: boolean }>;
  canManage: boolean;
}

const initialState: LocationActionState = {};

export function LocationTreeManager({
  locations,
  locationTypes,
  roomTypes,
  statuses,
  canManage,
}: LocationTreeManagerProps) {
  const t = useTranslations("locations");
  const tCommon = useTranslations("common");

  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const loc of locations) {
      map[loc.id] = true;
    }
    return map;
  });

  const [mode, setMode] = useState<"create" | "edit" | "reparent" | null>(null);
  const [activeNode, setActiveNode] = useState<LocationNodeItem | null>(null);
  const [defaultParentId, setDefaultParentId] = useState<string>("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [createState, createAction, creating] = useActionState(createLocationAction, initialState);
  const [editState, editAction, editing] = useActionState(updateLocationAction, initialState);
  const [reparentState, reparentAction, reparenting] = useActionState(
    reparentLocationAction,
    initialState
  );

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, LocationNodeItem[]>();
    const presentIds = new Set(locations.map((l) => l.id));

    for (const loc of locations) {
      // Nếu node cha nằm ngoài danh sách (ví dụ đang lọc từ node con), coi là node gốc hiển thị
      const key = loc.parentId && presentIds.has(loc.parentId) ? loc.parentId : null;
      const list = map.get(key) ?? [];
      list.push(loc);
      map.set(key, list);
    }
    return map;
  }, [locations]);

  const hiddenStatusCodes = useMemo(
    () => new Set(statuses.filter((s) => s.hidesFromScope).map((s) => s.code)),
    [statuses]
  );

  const statusLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of statuses) {
      map.set(s.code, s.name);
    }
    return map;
  }, [statuses]);

  function toggleExpand(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleToggleHidden(loc: LocationNodeItem) {
    const isHidden = hiddenStatusCodes.has(loc.status);
    setActionError(null);
    startTransition(async () => {
      const res = await toggleLocationHiddenAction(loc.id, !isHidden);
      if (res.error) {
        setActionError(res.error);
      }
    });
  }

  function renderTreeNodes(parentId: string | null, depth: number) {
    const nodes = childrenMap.get(parentId) ?? [];
    return nodes.map((loc) => {
      const children = childrenMap.get(loc.id) ?? [];
      const isExpanded = expanded[loc.id] ?? true;
      const isHidden = hiddenStatusCodes.has(loc.status);

      return (
        <div key={loc.id} className="space-y-1">
          <div
            className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5 sm:flex-row sm:items-center sm:justify-between"
            style={{ marginLeft: `${Math.min(depth * 16, 48)}px` }}
          >
            <div className="flex min-w-0 items-center gap-2">
              {children.length > 0 ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(loc.id)}
                  className="rounded p-1 hover:bg-accent"
                  aria-label={isExpanded ? t("collapse") : t("expand")}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <span className="w-6 shrink-0" />
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-primary">{loc.code}</span>
                  <span className="truncate text-sm font-medium">{loc.name}</span>
                  <Badge variant="outline" className="text-[11px]">
                    {loc.locationType.name}
                  </Badge>
                  {loc.roomType ? (
                    <Badge variant="secondary" className="text-[11px]">
                      {loc.roomType.name}
                    </Badge>
                  ) : null}
                  <Badge variant={isHidden ? "outline" : "default"} className="text-[11px]">
                    {statusLabelMap.get(loc.status) ?? loc.status}
                  </Badge>
                  {loc.needsVerification ? (
                    <Badge variant="outline" className="border-amber-500 text-amber-700 text-[11px]">
                      {t("needsVerificationBadge")}
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>

            {canManage ? (
              <div className="flex flex-wrap items-center gap-1 pl-8 sm:pl-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActiveNode(null);
                    setDefaultParentId(loc.id);
                    setMode("create");
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("addChild")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActiveNode(loc);
                    setMode("edit");
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tCommon("edit")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActiveNode(loc);
                    setMode("reparent");
                  }}
                >
                  <MoveRight className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("reparent")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => handleToggleHidden(loc)}
                >
                  {isHidden ? (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("restore")}</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("hide")}</span>
                    </>
                  )}
                </Button>
              </div>
            ) : null}
          </div>

          {isExpanded && children.length > 0 ? renderTreeNodes(loc.id, depth + 1) : null}
        </div>
      );
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <FolderTree className="h-5 w-5 text-primary" />
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        {canManage ? (
          <Button
            type="button"
            onClick={() => {
              setActiveNode(null);
              setDefaultParentId("");
              setMode("create");
            }}
          >
            <Plus className="h-4 w-4" />
            {t("addRoot")}
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      {mode === "create" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("createTitle")}</CardTitle>
            <CardDescription>{t("createSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {createState.error ? (
                <p className="sm:col-span-2 text-sm text-destructive">{createState.error}</p>
              ) : null}
              {createState.ok ? (
                <p className="sm:col-span-2 text-sm text-emerald-700">{tCommon("saved")}</p>
              ) : null}

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("parentLabel")}</label>
                <select
                  name="parentId"
                  defaultValue={defaultParentId}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{t("rootOption")}</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("typeLabel")}</label>
                <select
                  name="typeId"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {locationTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name} ({lt.levelOrder})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("codeLabel")}</label>
                <input
                  name="code"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("nameLabel")}</label>
                <input
                  name="name"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("roomTypeLabel")}</label>
                <select
                  name="roomTypeId"
                  defaultValue=""
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{tCommon("none")}</option>
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("statusLabel")}</label>
                <select
                  name="status"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {statuses.map((st) => (
                    <option key={st.id} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("sortOrderLabel")}</label>
                <input
                  name="sortOrder"
                  type="number"
                  defaultValue={0}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" name="needsVerification" />
                {t("needsVerificationLabel")}
              </label>

              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={creating}>
                  {tCommon("save")}
                </Button>
                <Button type="button" variant="outline" onClick={() => setMode(null)}>
                  {tCommon("close")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {mode === "edit" && activeNode ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {t("editTitle")}: {activeNode.code}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form action={editAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={activeNode.id} />
              {editState.error ? (
                <p className="sm:col-span-2 text-sm text-destructive">{editState.error}</p>
              ) : null}
              {editState.ok ? (
                <p className="sm:col-span-2 text-sm text-emerald-700">{tCommon("saved")}</p>
              ) : null}

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("codeLabel")}</label>
                <input
                  name="code"
                  defaultValue={activeNode.code}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("nameLabel")}</label>
                <input
                  name="name"
                  defaultValue={activeNode.name}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("roomTypeLabel")}</label>
                <select
                  name="roomTypeId"
                  defaultValue={activeNode.roomTypeId ?? ""}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{tCommon("none")}</option>
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("statusLabel")}</label>
                <select
                  name="status"
                  defaultValue={activeNode.status}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {statuses.map((st) => (
                    <option key={st.id} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("sortOrderLabel")}</label>
                <input
                  name="sortOrder"
                  type="number"
                  defaultValue={activeNode.sortOrder}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input
                  type="checkbox"
                  name="needsVerification"
                  defaultChecked={activeNode.needsVerification}
                />
                {t("needsVerificationLabel")}
              </label>

              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={editing}>
                  {tCommon("save")}
                </Button>
                <Button type="button" variant="outline" onClick={() => setMode(null)}>
                  {tCommon("close")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {mode === "reparent" && activeNode ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {t("reparentTitle")}: {activeNode.code} — {activeNode.name}
            </CardTitle>
            <CardDescription>{t("reparentSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={reparentAction} className="space-y-3">
              <input type="hidden" name="locationId" value={activeNode.id} />
              {reparentState.error ? (
                <p className="text-sm text-destructive">{reparentState.error}</p>
              ) : null}
              {reparentState.ok ? (
                <p className="text-sm text-emerald-700">{tCommon("saved")}</p>
              ) : null}

              <div className="space-y-1">
                <label className="text-xs font-medium">{t("newParentLabel")}</label>
                <select
                  name="newParentId"
                  defaultValue={activeNode.parentId ?? ""}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{t("rootOption")}</option>
                  {locations
                    .filter((l) => l.id !== activeNode.id && !l.path.startsWith(activeNode.path))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} — {l.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={reparenting}>
                  {t("confirmReparent")}
                </Button>
                <Button type="button" variant="outline" onClick={() => setMode(null)}>
                  {tCommon("close")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-2">
        {locations.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              {t("empty")}
            </CardContent>
          </Card>
        ) : (
          renderTreeNodes(null, 0)
        )}
      </div>
    </div>
  );
}
