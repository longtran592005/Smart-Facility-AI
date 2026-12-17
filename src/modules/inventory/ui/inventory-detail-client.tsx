"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  Loader2,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  applyInventorySessionAction,
  cancelInventorySessionAction,
  saveInventoryDraftAction,
  submitInventorySessionAction,
} from "@/modules/inventory/actions";

export type InventoryResultType =
  | "OK"
  | "MISSING"
  | "FAULTY"
  | "MISPLACED"
  | "EXTRA"
  | "UNCOUNTED";

interface InventoryRecordRow {
  id: string;
  locationId: string;
  assetId: string | null;
  categoryId: string;
  expectedQty: number;
  expectedBrokenQty: number | null;
  expectedStatus: string | null;
  countedQty: number | null;
  countedBrokenQty: number | null;
  result: InventoryResultType;
  misplacedLocationId: string | null;
  note: string | null;
  location: { id: string; code: string; name: string };
  asset: { id: string; assetCode: string; name: string; status: string } | null;
  category: {
    id: string;
    code: string;
    name: string;
    trackingMode: "SERIALIZED" | "BULK";
  };
}

interface InventoryDetailClientProps {
  session: {
    id: string;
    status: "OPEN" | "SUBMITTED" | "APPLIED" | "CANCELLED";
    note: string | null;
    location: { id: string; code: string; name: string };
    createdBy: { id: string; name: string };
  };
  initialRecords: InventoryRecordRow[];
  groups: Array<{
    id: string;
    locationId: string;
    code: string;
    name: string;
    members: Array<{ assetId: string }>;
  }>;
  allRooms: Array<{ id: string; code: string; name: string }>;
  permissions: { canPerform: boolean; canManage: boolean };
}

export function InventoryDetailClient({
  session,
  initialRecords,
  groups,
  allRooms,
  permissions,
}: InventoryDetailClientProps) {
  const t = useTranslations("inventory");
  const router = useRouter();

  const [records, setRecords] = useState<InventoryRecordRow[]>(initialRecords);
  const [onlyUncounted, setOnlyUncounted] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pendingChangesRef = useRef<Map<string, InventoryRecordRow>>(new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEditable = session.status === "OPEN" && permissions.canPerform;

  async function flushPendingDrafts() {
    const entries = Array.from(pendingChangesRef.current.values());
    if (entries.length === 0) return;
    pendingChangesRef.current.clear();

    setSavingDraft(true);
    for (let i = 0; i < entries.length; i += 100) {
      const batch = entries.slice(i, i + 100);
      const res = await saveInventoryDraftAction({
        sessionId: session.id,
        items: batch.map((r) => ({
          recordId: r.id,
          result: r.result,
          countedQty: r.countedQty,
          countedBrokenQty: r.countedBrokenQty,
          misplacedLocationId: r.misplacedLocationId,
          note: r.note,
        })),
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        break;
      }
    }
    setSavingDraft(false);
    setDraftSavedAt(new Date().toLocaleTimeString("vi-VN"));
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function queueRecordChange(updated: InventoryRecordRow) {
    setRecords((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r))
    );
    pendingChangesRef.current.set(updated.id, updated);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void flushPendingDrafts();
    }, 600);
  }

  function markGroupOk(groupId: string) {
    if (!isEditable) return;
    const grp = groups.find((g) => g.id === groupId);
    if (!grp) return;
    const assetSet = new Set(grp.members.map((m) => m.assetId));

    setRecords((prev) =>
      prev.map((r) => {
        if (r.assetId && assetSet.has(r.assetId)) {
          const next = { ...r, result: "OK" as const };
          pendingChangesRef.current.set(next.id, next);
          return next;
        }
        return r;
      })
    );
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void flushPendingDrafts();
    }, 300);
  }

  function exportToCsv() {
    const headers = [
      "Phòng",
      "Mã tài sản",
      "Loại tài sản",
      "Chế độ",
      "Hệ thống",
      "Thực đếm",
      "Hỏng",
      "Kết quả",
      "Ghi chú",
    ];
    const escapeCell = (val: string | number | null | undefined) => {
      const s = String(val ?? "");
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = records.map((r) => [
      `${r.location.code} (${r.location.name})`,
      r.asset?.assetCode ?? "-",
      r.category.name,
      r.category.trackingMode,
      r.expectedQty,
      r.countedQty ?? "",
      r.countedBrokenQty ?? "",
      t(`result.${r.result}` as const),
      r.note ?? "",
    ]);

    const csvContent =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kiem-ke-${session.location.code}-${session.id.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSubmit() {
    setBusyAction("submit");
    setErrorMsg(null);
    await flushPendingDrafts();
    const res = await submitInventorySessionAction(session.id);
    setBusyAction(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  async function handleApply() {
    setBusyAction("apply");
    setErrorMsg(null);
    await flushPendingDrafts();
    const res = await applyInventorySessionAction(session.id);
    setBusyAction(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  async function handleCancel() {
    setBusyAction("cancel");
    setErrorMsg(null);
    const res = await cancelInventorySessionAction(session.id);
    setBusyAction(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  const discrepancies = useMemo(() => {
    return records.filter((r) => {
      if (r.assetId) {
        return r.result !== "OK" && r.result !== "UNCOUNTED";
      }
      return (
        r.countedQty !== null &&
        (r.countedQty !== r.expectedQty ||
          (r.countedBrokenQty ?? r.expectedBrokenQty ?? 0) !==
            (r.expectedBrokenQty ?? 0))
      );
    });
  }, [records]);

  const recordsByLocation = useMemo(() => {
    const map = new Map<
      string,
      { location: { id: string; code: string; name: string }; rows: InventoryRecordRow[] }
    >();
    for (const r of records) {
      if (onlyUncounted && r.result !== "UNCOUNTED") continue;
      if (!map.has(r.locationId)) {
        map.set(r.locationId, { location: r.location, rows: [] });
      }
      map.get(r.locationId)!.rows.push(r);
    }
    return Array.from(map.values());
  }, [records, onlyUncounted]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">
              {t("title")}: {session.location.code}
            </h1>
            <Badge variant="secondary">
              {t(`status.${session.status}` as const)}
            </Badge>
            {savingDraft ? (
              <span className="text-xs text-muted-foreground">
                {t("savingDraft")}
              </span>
            ) : draftSavedAt ? (
              <span className="text-xs text-emerald-600">
                {t("savedDraft")} ({draftSavedAt})
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{session.location.name}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={onlyUncounted ? "default" : "outline"}
            size="sm"
            onClick={() => setOnlyUncounted((v) => !v)}
          >
            {t("onlyUncounted")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportToCsv}
            className="gap-1.5"
          >
            <Download className="h-4 w-4" />
            {t("exportCsv")}
          </Button>
          {isEditable ? (
            <Button
              type="button"
              size="sm"
              disabled={busyAction !== null}
              onClick={handleSubmit}
              className="gap-1.5"
            >
              {busyAction === "submit" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {t("submitButton")}
            </Button>
          ) : null}
          {permissions.canManage &&
          (session.status === "SUBMITTED" || session.status === "OPEN") ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={busyAction !== null}
                onClick={handleApply}
                className="gap-1.5"
              >
                <ShieldCheck className="h-4 w-4" />
                {t("applyButton")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busyAction !== null}
                onClick={handleCancel}
                className="gap-1.5"
              >
                <XCircle className="h-4 w-4" />
                {t("cancelButton")}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {/* Bảng chênh lệch */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            {t("discrepancyTitle", { count: discrepancies.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {discrepancies.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("noDiscrepancy")}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {discrepancies.slice(0, 30).map((d) => (
                <Badge key={d.id} variant="outline" className="text-xs">
                  {d.asset
                    ? `${d.asset.assetCode}: ${t(`result.${d.result}` as const)}`
                    : `${d.location.code} ${d.category.name}: ${d.expectedQty} → ${d.countedQty}`}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Checklist theo phòng */}
      {recordsByLocation.map(({ location, rows }) => {
        const roomGroups = groups.filter((g) => g.locationId === location.id);
        return (
          <Card key={location.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  {location.code} — {location.name}
                </CardTitle>
                {isEditable && roomGroups.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {roomGroups.map((g) => (
                      <Button
                        key={g.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => markGroupOk(g.id)}
                        className="h-7 gap-1 px-2 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        {t("markRowOk", { row: g.name })}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {rows.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col gap-2 rounded-md border border-border p-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="font-medium">
                      {r.asset ? (
                        <span className="font-mono">{r.asset.assetCode}</span>
                      ) : (
                        r.category.name
                      )}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {r.asset
                          ? `${r.category.name} (${r.expectedStatus})`
                          : `${t("expectedLabel")}: ${r.expectedQty} (hỏng ${r.expectedBrokenQty ?? 0})`}
                      </span>
                    </div>
                  </div>

                  {r.asset ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(["OK", "MISSING", "FAULTY", "MISPLACED"] as const).map(
                        (opt) => (
                          <button
                            key={opt}
                            type="button"
                            disabled={!isEditable}
                            onClick={() =>
                              queueRecordChange({ ...r, result: opt })
                            }
                            className={`rounded border px-2 py-1 text-xs font-medium transition ${
                              r.result === opt
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-input bg-card hover:bg-accent"
                            }`}
                          >
                            {t(`result.${opt}` as const)}
                          </button>
                        )
                      )}
                      {r.result === "MISPLACED" ? (
                        <select
                          disabled={!isEditable}
                          value={r.misplacedLocationId ?? ""}
                          onChange={(e) =>
                            queueRecordChange({
                              ...r,
                              misplacedLocationId: e.target.value || null,
                            })
                          }
                          className="h-7 rounded border border-input bg-background px-2 text-xs"
                        >
                          <option value="">{t("misplacedRoomLabel")}</option>
                          {allRooms.map((rm) => (
                            <option key={rm.id} value={rm.id}>
                              {rm.code}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-xs text-muted-foreground">
                        {t("countedLabel")}
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!isEditable}
                        value={r.countedQty ?? ""}
                        onChange={(e) => {
                          const val =
                            e.target.value === "" ? null : Number(e.target.value);
                          queueRecordChange({
                            ...r,
                            countedQty: val,
                            result:
                              val === null
                                ? "UNCOUNTED"
                                : val === r.expectedQty
                                ? "OK"
                                : val < r.expectedQty
                                ? "MISSING"
                                : "EXTRA",
                          });
                        }}
                        className="h-8 w-20"
                      />
                      <label className="text-xs text-muted-foreground">
                        {t("brokenLabel")}
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!isEditable}
                        value={r.countedBrokenQty ?? ""}
                        onChange={(e) => {
                          const val =
                            e.target.value === "" ? null : Number(e.target.value);
                          queueRecordChange({
                            ...r,
                            countedBrokenQty: val,
                          });
                        }}
                        className="h-8 w-20"
                      />
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
