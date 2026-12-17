"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, Layers, Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  saveLocationTypeAction,
  saveRoomTypeAction,
  saveSystemStatusAction,
  type CatalogActionState,
} from "../actions";

interface RoomTypeRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  defaultCapacity: number | null;
  isActive: boolean;
}

interface LocationTypeRow {
  id: string;
  code: string;
  name: string;
  levelOrder: number;
  isActive: boolean;
}

interface SystemStatusRow {
  id: string;
  entityType: string;
  code: string;
  name: string;
  color: string;
  sortOrder: number;
  isDefault: boolean;
  hidesFromScope: boolean;
  isActive: boolean;
}

interface CatalogManagerProps {
  roomTypes: RoomTypeRow[];
  locationTypes: LocationTypeRow[];
  systemStatuses: SystemStatusRow[];
  canManage: boolean;
}

const initialState: CatalogActionState = {};

export function CatalogManager({
  roomTypes,
  locationTypes,
  systemStatuses,
  canManage,
}: CatalogManagerProps) {
  const t = useTranslations("catalog");
  const tCommon = useTranslations("common");
  const [tab, setTab] = useState<"roomTypes" | "locationTypes" | "statuses">("roomTypes");

  const [editingRoomType, setEditingRoomType] = useState<RoomTypeRow | null>(null);
  const [editingLocType, setEditingLocType] = useState<LocationTypeRow | null>(null);
  const [editingStatus, setEditingStatus] = useState<SystemStatusRow | null>(null);

  const [rtState, rtAction, rtPending] = useActionState(saveRoomTypeAction, initialState);
  const [ltState, ltAction, ltPending] = useActionState(saveLocationTypeAction, initialState);
  const [stState, stAction, stPending] = useActionState(saveSystemStatusAction, initialState);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={tab === "roomTypes" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("roomTypes")}
        >
          <Building2 className="h-4 w-4" />
          {t("tabs.roomTypes")}
        </Button>
        <Button
          type="button"
          variant={tab === "locationTypes" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("locationTypes")}
        >
          <Layers className="h-4 w-4" />
          {t("tabs.locationTypes")}
        </Button>
        <Button
          type="button"
          variant={tab === "statuses" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("statuses")}
        >
          <Tag className="h-4 w-4" />
          {t("tabs.statuses")}
        </Button>
      </div>

      {tab === "roomTypes" ? (
        <div className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {editingRoomType ? `${tCommon("edit")}: ${editingRoomType.code}` : t("addRoomType")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  key={editingRoomType?.id ?? "new-rt"}
                  action={rtAction}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {editingRoomType ? (
                    <input type="hidden" name="id" value={editingRoomType.id} />
                  ) : null}
                  {rtState.error ? (
                    <p className="sm:col-span-2 text-sm text-destructive">{rtState.error}</p>
                  ) : null}
                  {rtState.ok ? (
                    <p className="sm:col-span-2 text-sm text-emerald-700">{tCommon("saved")}</p>
                  ) : null}

                  <input
                    name="code"
                    defaultValue={editingRoomType?.code ?? ""}
                    placeholder={t("fields.code")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="name"
                    defaultValue={editingRoomType?.name ?? ""}
                    placeholder={t("fields.name")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="defaultCapacity"
                    type="number"
                    defaultValue={editingRoomType?.defaultCapacity ?? ""}
                    placeholder={t("fields.defaultCapacity")}
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="isActive"
                      defaultChecked={editingRoomType ? editingRoomType.isActive : true}
                    />
                    {tCommon("active")}
                  </label>

                  <div className="flex gap-2 sm:col-span-2">
                    <Button type="submit" disabled={rtPending}>
                      {tCommon("save")}
                    </Button>
                    {editingRoomType ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setEditingRoomType(null)}
                      >
                        {tCommon("cancel")}
                      </Button>
                    ) : null}
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {roomTypes.map((rt) => (
              <Card key={rt.id}>
                <CardContent className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{rt.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{rt.code}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={rt.isActive ? "default" : "outline"}>
                      {rt.isActive ? tCommon("active") : tCommon("inactive")}
                    </Badge>
                    {canManage ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingRoomType(rt)}
                      >
                        {tCommon("edit")}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "locationTypes" ? (
        <div className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {editingLocType
                    ? `${tCommon("edit")}: ${editingLocType.code}`
                    : t("addLocationType")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  key={editingLocType?.id ?? "new-lt"}
                  action={ltAction}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {editingLocType ? (
                    <input type="hidden" name="id" value={editingLocType.id} />
                  ) : null}
                  {ltState.error ? (
                    <p className="sm:col-span-2 text-sm text-destructive">{ltState.error}</p>
                  ) : null}
                  {ltState.ok ? (
                    <p className="sm:col-span-2 text-sm text-emerald-700">{tCommon("saved")}</p>
                  ) : null}

                  <input
                    name="code"
                    defaultValue={editingLocType?.code ?? ""}
                    placeholder={t("fields.code")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="name"
                    defaultValue={editingLocType?.name ?? ""}
                    placeholder={t("fields.name")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="levelOrder"
                    type="number"
                    defaultValue={editingLocType?.levelOrder ?? 1}
                    placeholder={t("fields.levelOrder")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="isActive"
                      defaultChecked={editingLocType ? editingLocType.isActive : true}
                    />
                    {tCommon("active")}
                  </label>

                  <div className="flex gap-2 sm:col-span-2">
                    <Button type="submit" disabled={ltPending}>
                      {tCommon("save")}
                    </Button>
                    {editingLocType ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setEditingLocType(null)}
                      >
                        {tCommon("cancel")}
                      </Button>
                    ) : null}
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {locationTypes.map((lt) => (
              <Card key={lt.id}>
                <CardContent className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {lt.name} ({lt.levelOrder})
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">{lt.code}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={lt.isActive ? "default" : "outline"}>
                      {lt.isActive ? tCommon("active") : tCommon("inactive")}
                    </Badge>
                    {canManage ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingLocType(lt)}
                      >
                        {tCommon("edit")}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "statuses" ? (
        <div className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {editingStatus ? `${tCommon("edit")}: ${editingStatus.code}` : t("addStatus")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  key={editingStatus?.id ?? "new-st"}
                  action={stAction}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  {editingStatus ? (
                    <input type="hidden" name="id" value={editingStatus.id} />
                  ) : null}
                  {stState.error ? (
                    <p className="sm:col-span-3 text-sm text-destructive">{stState.error}</p>
                  ) : null}
                  {stState.ok ? (
                    <p className="sm:col-span-3 text-sm text-emerald-700">{tCommon("saved")}</p>
                  ) : null}

                  <select
                    name="entityType"
                    defaultValue={editingStatus?.entityType ?? "LOCATION"}
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="LOCATION">LOCATION</option>
                    <option value="ASSET">ASSET</option>
                  </select>
                  <input
                    name="code"
                    defaultValue={editingStatus?.code ?? ""}
                    placeholder={t("fields.code")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="name"
                    defaultValue={editingStatus?.name ?? ""}
                    placeholder={t("fields.name")}
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="color"
                    defaultValue={editingStatus?.color ?? "#16a34a"}
                    placeholder="#16a34a"
                    required
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <input
                    name="sortOrder"
                    type="number"
                    defaultValue={editingStatus?.sortOrder ?? 0}
                    placeholder={t("fields.sortOrder")}
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                  <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        name="isDefault"
                        defaultChecked={editingStatus?.isDefault ?? false}
                      />
                      {t("fields.isDefault")}
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        name="hidesFromScope"
                        defaultChecked={editingStatus?.hidesFromScope ?? false}
                      />
                      {t("fields.hidesFromScope")}
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={editingStatus ? editingStatus.isActive : true}
                      />
                      {tCommon("active")}
                    </label>
                  </div>

                  <div className="flex gap-2 sm:col-span-3">
                    <Button type="submit" disabled={stPending}>
                      {tCommon("save")}
                    </Button>
                    {editingStatus ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setEditingStatus(null)}
                      >
                        {tCommon("cancel")}
                      </Button>
                    ) : null}
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {systemStatuses.map((st) => (
              <Card key={st.id}>
                <CardContent className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: st.color }}
                      />
                      <p className="truncate text-sm font-semibold">{st.name}</p>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      {st.entityType} • {st.code}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {st.isDefault ? <Badge variant="secondary">{t("fields.isDefault")}</Badge> : null}
                    <Badge variant={st.isActive ? "default" : "outline"}>
                      {st.isActive ? tCommon("active") : tCommon("inactive")}
                    </Badge>
                    {canManage ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingStatus(st)}
                      >
                        {tCommon("edit")}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
