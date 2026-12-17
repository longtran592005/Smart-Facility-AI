"use client";

import { useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Printer, QrCode, RefreshCw, Sparkles } from "lucide-react";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { backfillQrTokensAction, rotateQrTokenAction } from "../actions";

interface LocationItem {
  id: string;
  code: string;
  name: string;
  publicToken: string | null;
}

interface AssetItem {
  id: string;
  assetCode: string;
  name: string;
  publicToken: string | null;
  location: { id: string; code: string; name: string };
}

interface QrPrintManagerProps {
  canManage: boolean;
  locations: LocationItem[];
  assets: AssetItem[];
  missingLocCount: number;
  missingAssetCount: number;
  selectedLocationId: string;
}

type LabelSize = "small" | "medium" | "large";

const LABEL_DIMENSIONS: Record<LabelSize, { w: number; h: number }> = {
  small: { w: 45, h: 28 },
  medium: { w: 60, h: 36 },
  large: { w: 90, h: 50 },
};

export function QrPrintManager({
  canManage,
  locations,
  assets,
  missingLocCount,
  missingAssetCount,
  selectedLocationId,
}: QrPrintManagerProps) {
  const t = useTranslations("qr");
  const tCommon = useTranslations("common");

  const [targetMode, setTargetMode] = useState<"assets" | "locations">("assets");
  const [labelSize, setLabelSize] = useState<LabelSize>("medium");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [isPending, startTransition] = useTransition();

  const printableAssets = useMemo(
    () => assets.filter((a) => Boolean(a.publicToken)),
    [assets]
  );
  const printableLocations = useMemo(
    () => locations.filter((l) => Boolean(l.publicToken)),
    [locations]
  );

  const currentList = targetMode === "assets" ? printableAssets : printableLocations;

  if (!canManage) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{tCommon("noPermission")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size < 120) {
        next.add(id);
      }
      return next;
    });
  }

  function selectFirst120() {
    const ids = currentList.slice(0, 120).map((item) => item.id);
    setSelectedIds(new Set(ids));
  }

  function handleBackfill() {
    setErrorMessage(null);
    setStatusMessage(null);
    startTransition(async () => {
      const res = await backfillQrTokensAction();
      if (res.error) setErrorMessage(res.error);
      if (res.message) setStatusMessage(res.message);
    });
  }

  function handleRotate(targetType: "ASSET" | "LOCATION", targetId: string) {
    setErrorMessage(null);
    setStatusMessage(null);
    startTransition(async () => {
      const res = await rotateQrTokenAction(targetType, targetId);
      if (res.error) setErrorMessage(res.error);
      if (res.message) setStatusMessage(res.message);
    });
  }

  async function handleGeneratePdf() {
    const chosen = currentList.filter((item) => selectedIds.has(item.id)).slice(0, 120);
    if (chosen.length === 0) {
      setErrorMessage(t("selectAtLeastOne"));
      return;
    }

    setPrinting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const origin = window.location.origin;
      const dim = LABEL_DIMENSIONS[labelSize];
      const pageW = 210;
      const pageH = 297;
      const marginX = 10;
      const marginY = 10;
      const gap = 3;

      const cols = Math.max(1, Math.floor((pageW - marginX * 2 + gap) / (dim.w + gap)));
      const rows = Math.max(1, Math.floor((pageH - marginY * 2 + gap) / (dim.h + gap)));
      const perPage = cols * rows;

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

      for (let idx = 0; idx < chosen.length; idx++) {
        if (idx > 0 && idx % perPage === 0) {
          doc.addPage();
        }
        const posOnPage = idx % perPage;
        const col = posOnPage % cols;
        const row = Math.floor(posOnPage / cols);
        const x = marginX + col * (dim.w + gap);
        const y = marginY + row * (dim.h + gap);

        const item = chosen[idx];
        const token = item.publicToken!;
        const url = `${origin}/q/${token}`;
        const qrDataUrl = await QRCode.toDataURL(url, {
          errorCorrectionLevel: "M",
          margin: 1,
          width: 240,
        });

        doc.setDrawColor(200);
        doc.rect(x, y, dim.w, dim.h);

        const qrSize = Math.min(dim.h - 4, dim.w * 0.45);
        doc.addImage(qrDataUrl, "PNG", x + 2, y + (dim.h - qrSize) / 2, qrSize, qrSize);

        const codeText = "assetCode" in item ? item.assetCode : item.code;
        const subText = "assetCode" in item ? item.location.code : item.name;

        const textX = x + qrSize + 4;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(labelSize === "small" ? 9 : 11);
        doc.text(codeText, textX, y + dim.h * 0.45, { maxWidth: dim.w - qrSize - 6 });

        doc.setFont("helvetica", "normal");
        doc.setFontSize(labelSize === "small" ? 7 : 8);
        doc.text(subText, textX, y + dim.h * 0.72, { maxWidth: dim.w - qrSize - 6 });
      }

      doc.save(`tem-qr-${targetMode}-${chosen.length}.pdf`);
      setStatusMessage(t("pdfGenerated", { count: chosen.length }));
    } catch {
      setErrorMessage(t("pdfError"));
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <QrCode className="h-5 w-5 text-primary" />
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>

        <Button type="button" variant="outline" onClick={handleBackfill} disabled={isPending}>
          <Sparkles className="h-4 w-4" />
          {t("backfillButton", { locs: missingLocCount, assets: missingAssetCount })}
        </Button>
      </div>

      {errorMessage ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errorMessage}
        </p>
      ) : null}
      {statusMessage ? (
        <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">
          {statusMessage}
        </p>
      ) : null}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-3">
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={targetMode === "assets" ? "default" : "outline"}
              onClick={() => {
                setTargetMode("assets");
                setSelectedIds(new Set());
              }}
            >
              {t("tabAssets")} ({printableAssets.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={targetMode === "locations" ? "default" : "outline"}
              onClick={() => {
                setTargetMode("locations");
                setSelectedIds(new Set());
              }}
            >
              {t("tabLocations")} ({printableLocations.length})
            </Button>
          </div>

          <select
            value={labelSize}
            onChange={(e) => setLabelSize(e.target.value as LabelSize)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs sm:text-sm"
          >
            <option value="small">{t("sizes.small")}</option>
            <option value="medium">{t("sizes.medium")}</option>
            <option value="large">{t("sizes.large")}</option>
          </select>

          <Button type="button" size="sm" variant="outline" onClick={selectFirst120}>
            {t("select120")}
          </Button>

          <Button type="button" size="sm" onClick={handleGeneratePdf} disabled={printing}>
            <Printer className="h-4 w-4" />
            {printing ? t("printing") : t("printPdf", { count: selectedIds.size })}
          </Button>
        </CardContent>
      </Card>

      {targetMode === "assets" ? (
        <Card>
          <CardContent className="p-3">
            <form method="GET" className="flex flex-wrap gap-2">
              <select
                name="locationId"
                defaultValue={selectedLocationId}
                className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("allLocations")}</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name}
                  </option>
                ))}
              </select>
              <Button type="submit" size="sm">
                {t("filterButton")}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {currentList.map((item) => {
          const checked = selectedIds.has(item.id);
          const code = "assetCode" in item ? item.assetCode : item.code;
          const sub = "assetCode" in item ? `${item.location.code} • ${item.name}` : item.name;
          const itemType = "assetCode" in item ? "ASSET" : "LOCATION";

          return (
            <Card key={item.id} className={checked ? "border-primary" : ""}>
              <CardContent className="flex items-center justify-between gap-2 p-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(item.id)}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-primary">{code}</p>
                    <p className="truncate text-xs text-muted-foreground">{sub}</p>
                  </div>
                </label>

                <div className="flex shrink-0 items-center gap-1">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {item.publicToken?.slice(0, 6)}…
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={t("rotateToken")}
                    disabled={isPending}
                    onClick={() => handleRotate(itemType, item.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
