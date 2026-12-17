"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { applyImportBatchAction } from "@/modules/imports/actions";

interface PreviewResponse {
  alreadyApplied: boolean;
  batchId: string;
  status: string;
  stats: {
    totalRows?: number;
    validCount?: number;
    errorCount?: number;
    conflictCount?: number;
    ambiguousCount?: number;
  };
  errors: Array<{ rowNumber: number; message: string }>;
  validRows: Array<Record<string, unknown>>;
}

export function ImportsClient({
  recentBatches,
}: {
  recentBatches: Array<{
    id: string;
    type: string;
    status: string;
    filename: string;
    createdAt: string;
  }>;
}) {
  const t = useTranslations("imports");
  const router = useRouter();

  const [type, setType] = useState<"TIMETABLE" | "ASSETS">("TIMETABLE");
  const [file, setFile] = useState<File | null>(null);
  const [skipConflicts, setSkipConflicts] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function downloadTemplate(kind: "TIMETABLE" | "ASSETS") {
    const csv =
      kind === "TIMETABLE"
        ? "\uFEFFparty,room,title,dayOfWeek,startTime,endTime,startDate,weekCount,headcount\r\nCNTT-K18A,F2.09,Thực hành CSDL,2,07:00,09:30,2027-02-15,10,45\r\n"
        : "\uFEFFassetCode,name,category,room,status,serial\r\nF118-MC1,Máy chiếu Epson F1.18,PROJECTOR,F1.18,ACTIVE,SN001\r\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mau-${kind.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const fd = new FormData();
    fd.append("type", type);
    fd.append("file", file);

    const res = await fetch("/api/imports/parse", { method: "POST", body: fd });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      setMessage(json.error ?? "Lỗi đọc tệp.");
      return;
    }
    setPreview(json);
    if (json.alreadyApplied) {
      setMessage(t("alreadyApplied"));
    }
  }

  async function handleApply() {
    if (!preview?.batchId) return;
    setBusy(true);
    setMessage(null);
    const res = await applyImportBatchAction({
      batchId: preview.batchId,
      skipConflicts,
      duplicateAssetPolicy: "SKIP",
      overwriteAttributes: false,
      resolutions: {},
    });
    setBusy(false);
    if (!res.ok) {
      setMessage(res.error);
      return;
    }
    setMessage(`Đã áp dụng thành công ${res.data.appliedCount} bản ghi.`);
    setPreview(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {/* Xuất CSV */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Download className="h-4 w-4 text-primary" />
            {t("exportTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <a
            href="/api/exports?kind=ASSETS"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
          >
            {t("exportAssets")}
          </a>
          <a
            href="/api/exports?kind=FAULTS"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
          >
            {t("exportFaults")}
          </a>
          <a
            href="/api/exports?kind=TICKETS"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
          >
            {t("exportTickets")}
          </a>
          <a
            href="/api/exports?kind=ALLOCATIONS"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
          >
            {t("exportAllocations")}
          </a>
        </CardContent>
      </Card>

      {/* Form Import */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            {t("typeLabel")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleUpload} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={type}
                onChange={(e) =>
                  setType(e.target.value as "TIMETABLE" | "ASSETS")
                }
                className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="TIMETABLE">{t("typeTimetable")}</option>
                <option value="ASSETS">{t("typeAssets")}</option>
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => downloadTemplate(type)}
              >
                {t("downloadTemplate")}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-sm"
              />
              <Button type="submit" size="sm" disabled={busy || !file}>
                {busy ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-1 h-4 w-4" />
                )}
                {t("uploadButton")}
              </Button>
            </div>
          </form>

          {message ? (
            <p className="text-sm font-medium text-primary">{message}</p>
          ) : null}

          {preview && !preview.alreadyApplied ? (
            <div className="space-y-2 rounded-md border border-border p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">
                  Hợp lệ: {preview.stats.validCount ?? 0}
                </Badge>
                <Badge variant="outline">
                  Lỗi: {preview.stats.errorCount ?? 0}
                </Badge>
                {preview.stats.conflictCount ? (
                  <Badge variant="outline" className="text-destructive">
                    Trùng lịch: {preview.stats.conflictCount}
                  </Badge>
                ) : null}
              </div>

              {preview.errors.length > 0 ? (
                <div className="max-h-36 overflow-y-auto text-destructive">
                  {preview.errors.slice(0, 20).map((err, idx) => (
                    <p key={idx}>
                      Dòng {err.rowNumber}: {err.message}
                    </p>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {type === "TIMETABLE" ? (
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={skipConflicts}
                      onChange={(e) => setSkipConflicts(e.target.checked)}
                    />
                    <span>{t("skipConflicts")}</span>
                  </label>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || (preview.stats.validCount ?? 0) === 0}
                  onClick={handleApply}
                >
                  {t("applyButton")}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Lịch sử import */}
      <div className="space-y-2">
        {recentBatches.map((b) => (
          <Card key={b.id}>
            <CardContent className="flex items-center justify-between pt-4 text-xs">
              <span>
                <span className="font-mono font-semibold">{b.type}</span> —{" "}
                {b.filename}
              </span>
              <Badge variant="secondary">{b.status}</Badge>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
