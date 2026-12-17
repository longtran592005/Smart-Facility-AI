"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Grid3X3,
  List,
  Loader2,
  Pencil,
  Save,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  submitSeatFaultReportAction,
  updateRoomThresholdAction,
  updateSeatLayoutAction,
} from "@/modules/maintenance/actions";

interface SeatAsset {
  id: string;
  assetCode: string;
  name: string;
  status: string;
  categoryId: string;
}

interface SeatPositionItem {
  assetId: string;
  rowIndex: number;
  colIndex: number;
}

interface PendingReportItem {
  id: string;
  trust: string;
  status: string;
  description: string;
  createdAt: string;
  issueType: { id: string; name: string };
  items: Array<{ assetId: string | null }>;
}

interface SeatLayoutViewProps {
  location: {
    id: string;
    code: string;
    name: string;
    minAvailableThreshold: number | null;
    minAvailableCategoryId: string | null;
  };
  initialLayout: {
    id: string;
    rows: number;
    cols: number;
    orientation: "FRONT_TO_BACK" | "BACK_TO_FRONT" | "LEFT_TO_RIGHT" | "RIGHT_TO_LEFT";
    rowLabels: string[] | null;
    isEstimated: boolean;
    positions: SeatPositionItem[];
  } | null;
  assets: SeatAsset[];
  pendingReports: PendingReportItem[];
  issueTypes: Array<{ id: string; code: string; name: string }>;
  categories: Array<{ id: string; code: string; name: string }>;
  unverifiedAssetIds: string[];
  stats: { total: number; available: number };
  permissions: {
    canReport: boolean;
    canEditLayout: boolean;
    canManageFault: boolean;
  };
}

function getShortAssetLabel(assetCode: string): string {
  const parts = assetCode.split("-");
  return parts.length > 1 ? parts[parts.length - 1] : assetCode;
}

export function SeatLayoutView({
  location,
  initialLayout,
  assets,
  pendingReports,
  issueTypes,
  categories,
  unverifiedAssetIds,
  stats,
  permissions,
}: SeatLayoutViewProps) {
  const t = useTranslations("seats");
  const tMaint = useTranslations("maintenance");
  const tFaults = useTranslations("faults");

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [onlyFaulty, setOnlyFaulty] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dragMode, setDragMode] = useState<"add" | "remove">("add");

  // Báo hỏng nhanh
  const [issueTypeId, setIssueTypeId] = useState(issueTypes[0]?.id ?? "");
  const [description, setDescription] = useState("");
  const [submittingFault, setSubmittingFault] = useState(false);

  // Chỉnh sửa sơ đồ
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(initialLayout?.rows ?? 4);
  const [cols, setCols] = useState(initialLayout?.cols ?? 30);
  const [orientation, setOrientation] = useState<
    "FRONT_TO_BACK" | "BACK_TO_FRONT" | "LEFT_TO_RIGHT" | "RIGHT_TO_LEFT"
  >(initialLayout?.orientation ?? "FRONT_TO_BACK");
  const [isEstimated, setIsEstimated] = useState(
    initialLayout?.isEstimated ?? true
  );
  const [positions, setPositions] = useState<SeatPositionItem[]>(
    initialLayout?.positions ?? []
  );
  const [swapSource, setSwapSource] = useState<{
    rowIndex: number;
    colIndex: number;
    assetId: string | null;
  } | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);

  // Ngưỡng cảnh báo
  const [thresholdInput, setThresholdInput] = useState<string>(
    location.minAvailableThreshold !== null
      ? String(location.minAvailableThreshold)
      : ""
  );
  const [thresholdCategoryId, setThresholdCategoryId] = useState<string>(
    location.minAvailableCategoryId ?? categories[0]?.id ?? ""
  );
  const [savingThreshold, setSavingThreshold] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    message: string;
  } | null>(null);

  const unverifiedSet = useMemo(
    () => new Set(unverifiedAssetIds),
    [unverifiedAssetIds]
  );
  const assetById = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets]
  );

  const cellToAssetId = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of positions) {
      map.set(`${p.rowIndex}:${p.colIndex}`, p.assetId);
    }
    return map;
  }, [positions]);

  const assignedAssetIds = useMemo(
    () => new Set(positions.map((p) => p.assetId)),
    [positions]
  );
  const unassignedAssets = useMemo(
    () => assets.filter((a) => !assignedAssetIds.has(a.id)),
    [assets, assignedAssetIds]
  );

  const displayRowIndices = useMemo(() => {
    const list = Array.from({ length: rows }, (_, i) => i + 1);
    return orientation === "BACK_TO_FRONT" ? list.reverse() : list;
  }, [rows, orientation]);

  const displayColIndices = useMemo(() => {
    const list = Array.from({ length: cols }, (_, i) => i + 1);
    return orientation === "RIGHT_TO_LEFT" ? list.reverse() : list;
  }, [cols, orientation]);

  function getRowLabel(rowIndex: number): string {
    if (
      initialLayout?.rowLabels &&
      Array.isArray(initialLayout.rowLabels) &&
      initialLayout.rowLabels[rowIndex - 1]
    ) {
      return initialLayout.rowLabels[rowIndex - 1];
    }
    return t("rowLabel", { index: rowIndex });
  }

  function getCellColorClass(asset: SeatAsset | undefined, isSelected: boolean) {
    if (!asset) {
      return "border-dashed border-border bg-muted/30 text-muted-foreground";
    }
    if (isSelected) {
      return "border-primary bg-primary text-primary-foreground ring-2 ring-primary/40";
    }
    if (asset.status === "FAULTY") {
      return "border-red-500/60 bg-red-500/15 text-red-700 dark:text-red-300";
    }
    if (asset.status === "UNDER_REPAIR") {
      return "border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300";
    }
    if (unverifiedSet.has(asset.id)) {
      return "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300";
    }
    return "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }

  function toggleRowSelection(rowIndex: number) {
    if (editing || !permissions.canReport) return;
    const rowAssetIds: string[] = [];
    for (let c = 1; c <= cols; c += 1) {
      const aId = cellToAssetId.get(`${rowIndex}:${c}`);
      if (aId) rowAssetIds.push(aId);
    }
    if (rowAssetIds.length === 0) return;

    const allSelected = rowAssetIds.every((id) => selectedAssetIds.includes(id));
    if (allSelected) {
      setSelectedAssetIds((prev) =>
        prev.filter((id) => !rowAssetIds.includes(id))
      );
    } else {
      setSelectedAssetIds((prev) =>
        Array.from(new Set([...prev, ...rowAssetIds]))
      );
    }
  }

  function handleCellClick(rowIndex: number, colIndex: number, assetId: string | null) {
    if (editing) {
      if (!swapSource) {
        setSwapSource({ rowIndex, colIndex, assetId });
        return;
      }
      if (
        swapSource.rowIndex === rowIndex &&
        swapSource.colIndex === colIndex
      ) {
        setSwapSource(null);
        return;
      }
      // Hoán đổi hoặc di chuyển máy
      setPositions((prev) => {
        const filtered = prev.filter(
          (p) =>
            !(p.rowIndex === rowIndex && p.colIndex === colIndex) &&
            !(
              p.rowIndex === swapSource.rowIndex &&
              p.colIndex === swapSource.colIndex
            )
        );
        if (swapSource.assetId) {
          filtered.push({
            assetId: swapSource.assetId,
            rowIndex,
            colIndex,
          });
        }
        if (assetId) {
          filtered.push({
            assetId,
            rowIndex: swapSource.rowIndex,
            colIndex: swapSource.colIndex,
          });
        }
        return filtered;
      });
      setSwapSource(null);
      return;
    }

    if (!assetId || !permissions.canReport) return;
    setSelectedAssetIds((prev) =>
      prev.includes(assetId)
        ? prev.filter((id) => id !== assetId)
        : [...prev, assetId]
    );
  }

  function handleMouseDownCell(assetId: string | null) {
    if (editing || !assetId || !permissions.canReport) return;
    setIsDragging(true);
    const already = selectedAssetIds.includes(assetId);
    setDragMode(already ? "remove" : "add");
  }

  function handleMouseEnterCell(assetId: string | null) {
    if (!isDragging || editing || !assetId || !permissions.canReport) return;
    setSelectedAssetIds((prev) => {
      if (dragMode === "add") {
        return prev.includes(assetId) ? prev : [...prev, assetId];
      }
      return prev.filter((id) => id !== assetId);
    });
  }

  async function handleSubmitFaultReport() {
    if (selectedAssetIds.length === 0 || !issueTypeId) return;
    setSubmittingFault(true);
    setFeedback(null);
    const res = await submitSeatFaultReportAction({
      locationId: location.id,
      issueTypeId,
      description,
      assetIds: selectedAssetIds,
      bulkItems: [],
      attachmentIds: [],
      source: "WEB",
      honeypot: "",
    });
    setSubmittingFault(false);
    if (!res.ok) {
      setFeedback({ type: "error", message: res.error });
      return;
    }
    setSelectedAssetIds([]);
    setDescription("");
    setFeedback({
      type: "ok",
      message: res.data.thresholdAlert && res.data.availableCount !== null
        ? `${tMaint("successVerified")} ${tMaint("thresholdAlertNotice", { available: res.data.availableCount })}`
        : tMaint("successVerified"),
    });
  }

  async function handleSaveLayout() {
    setSavingLayout(true);
    setFeedback(null);
    const res = await updateSeatLayoutAction({
      locationId: location.id,
      rows,
      cols,
      orientation,
      rowLabels: initialLayout?.rowLabels ?? undefined,
      isEstimated,
      positions,
    });
    setSavingLayout(false);
    if (!res.ok) {
      setFeedback({ type: "error", message: res.error });
      return;
    }
    setEditing(false);
    setSwapSource(null);
    setFeedback({ type: "ok", message: t("saveLayout") });
  }

  async function handleSaveThreshold() {
    setSavingThreshold(true);
    setFeedback(null);
    const parsed =
      thresholdInput.trim() === "" ? null : Math.max(0, Number(thresholdInput));
    const finalThreshold = Number.isNaN(parsed) ? null : parsed;
    const res = await updateRoomThresholdAction({
      locationId: location.id,
      minAvailableThreshold: finalThreshold,
      minAvailableCategoryId:
        finalThreshold === null ? null : thresholdCategoryId || null,
    });
    setSavingThreshold(false);
    if (!res.ok) {
      setFeedback({ type: "error", message: res.error });
      return;
    }
    setFeedback({ type: "ok", message: t("saveThreshold") });
  }

  const filteredListAssets = useMemo(() => {
    if (!onlyFaulty) return assets;
    return assets.filter(
      (a) =>
        a.status === "FAULTY" ||
        a.status === "UNDER_REPAIR" ||
        unverifiedSet.has(a.id)
    );
  }, [assets, onlyFaulty, unverifiedSet]);

  return (
    <div
      className="space-y-4"
      onMouseUp={() => setIsDragging(false)}
      onMouseLeave={() => setIsDragging(false)}
    >
      {/* Header phòng máy */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">
              {t("title")}: {location.code}
            </h1>
            <Badge variant="secondary">
              {t("availableCount", {
                available: stats.available,
                total: stats.total,
              })}
            </Badge>
            {isEstimated ? (
              <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">
                {t("estimatedBadge")}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{location.name}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={viewMode === "grid" ? "default" : "outline"}
            size="sm"
            onClick={() => setViewMode("grid")}
            className="gap-1.5"
          >
            <Grid3X3 className="h-4 w-4" />
            {t("gridMode")}
          </Button>
          <Button
            type="button"
            variant={viewMode === "list" ? "default" : "outline"}
            size="sm"
            onClick={() => setViewMode("list")}
            className="gap-1.5"
          >
            <List className="h-4 w-4" />
            {t("listMode")}
          </Button>
          <Button
            type="button"
            variant={onlyFaulty ? "destructive" : "outline"}
            size="sm"
            onClick={() => setOnlyFaulty((v) => !v)}
          >
            {t("onlyFaulty")}
          </Button>
          {permissions.canEditLayout ? (
            <Button
              type="button"
              variant={editing ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setEditing((v) => !v);
                setSwapSource(null);
              }}
              className="gap-1.5"
            >
              <Pencil className="h-4 w-4" />
              {t("editLayout")}
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div
          className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {/* Chú thích màu trạng thái */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{t("legendTitle")}</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-emerald-500/50 bg-emerald-500/20" />
          {t("legendActive")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-amber-500/60 bg-amber-500/20" />
          {t("legendUnverified")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-red-500/60 bg-red-500/20" />
          {t("legendFaulty")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-blue-500/60 bg-blue-500/20" />
          {t("legendUnderRepair")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-dashed border-border bg-muted/30" />
          {t("legendEmpty")}
        </span>
      </div>

      {/* Thanh chỉnh sửa sơ đồ */}
      {editing ? (
        <Card>
          <CardContent className="space-y-3 pt-4">
            <p className="text-xs text-muted-foreground">{t("swapInstruction")}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  {t("rowsLabel")}
                </label>
                <Input
                  type="number"
                  min={1}
                  max={30}
                  value={rows}
                  onChange={(e) =>
                    setRows(Math.min(30, Math.max(1, Number(e.target.value) || 1)))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  {t("colsLabel")}
                </label>
                <Input
                  type="number"
                  min={1}
                  max={60}
                  value={cols}
                  onChange={(e) =>
                    setCols(Math.min(60, Math.max(1, Number(e.target.value) || 1)))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  {t("orientationLabel")}
                </label>
                <select
                  value={orientation}
                  onChange={(e) =>
                    setOrientation(
                      e.target.value as
                        | "FRONT_TO_BACK"
                        | "BACK_TO_FRONT"
                        | "LEFT_TO_RIGHT"
                        | "RIGHT_TO_LEFT"
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="FRONT_TO_BACK">{t("orientations.FRONT_TO_BACK")}</option>
                  <option value="BACK_TO_FRONT">{t("orientations.BACK_TO_FRONT")}</option>
                  <option value="LEFT_TO_RIGHT">{t("orientations.LEFT_TO_RIGHT")}</option>
                  <option value="RIGHT_TO_LEFT">{t("orientations.RIGHT_TO_LEFT")}</option>
                </select>
              </div>
              <div className="flex items-end gap-2">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={!isEstimated}
                    onChange={(e) => setIsEstimated(!e.target.checked)}
                  />
                  <span>{t("surveyedLabel")}</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSaveLayout}
                  disabled={savingLayout}
                  className="ml-auto gap-1.5"
                >
                  {savingLayout ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {t("saveLayout")}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <div className="w-56">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("thresholdLabel")}
                </label>
                <Input
                  type="number"
                  min={0}
                  placeholder={t("thresholdPlaceholder")}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                />
              </div>
              <div className="w-56">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("thresholdCategoryLabel")}
                </label>
                <select
                  value={thresholdCategoryId}
                  onChange={(e) => setThresholdCategoryId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">--</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSaveThreshold}
                disabled={savingThreshold}
              >
                {t("saveThreshold")}
              </Button>
            </div>

            {unassignedAssets.length > 0 ? (
              <div className="space-y-1 border-t border-border pt-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("unassignedAssets", { count: unassignedAssets.length })}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {unassignedAssets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setSwapSource({ rowIndex: -1, colIndex: -1, assetId: a.id })
                      }
                      className={`rounded border px-2 py-1 font-mono text-xs ${
                        swapSource?.assetId === a.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card"
                      }`}
                    >
                      {getShortAssetLabel(a.assetCode)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Thanh báo hỏng nhanh khi đã chọn >= 1 máy */}
      {permissions.canReport && selectedAssetIds.length > 0 && !editing ? (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-primary">
                {t("selectedCount", { count: selectedAssetIds.length })}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={issueTypeId}
                  onChange={(e) => setIssueTypeId(e.target.value)}
                  className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {issueTypes.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedAssetIds([])}
                >
                  {t("clearSelection", { count: selectedAssetIds.length })}
                </Button>
              </div>
            </div>
            <div className="flex-1">
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                placeholder={tMaint("descriptionPlaceholder")}
              />
            </div>
            <Button
              type="button"
              onClick={handleSubmitFaultReport}
              disabled={submittingFault || !issueTypeId}
              className="gap-1.5"
            >
              {submittingFault ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wrench className="h-4 w-4" />
              )}
              {t("reportSelected", { count: selectedAssetIds.length })}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Nội dung chính: Lưới hoặc Danh sách */}
      {viewMode === "grid" ? (
        initialLayout || editing ? (
          <div className="overflow-x-auto rounded-lg border border-border bg-card p-3 select-none">
            <div className="inline-block min-w-full space-y-2">
              {displayRowIndices.map((rowIndex) => (
                <div key={rowIndex} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleRowSelection(rowIndex)}
                    className="sticky left-0 z-10 min-h-10 w-20 shrink-0 rounded border border-border bg-card px-2 text-left text-xs font-semibold shadow-sm hover:bg-accent"
                  >
                    {getRowLabel(rowIndex)}
                  </button>
                  <div className="flex gap-1">
                    {displayColIndices.map((colIndex) => {
                      const aId = cellToAssetId.get(`${rowIndex}:${colIndex}`) ?? null;
                      const asset = aId ? assetById.get(aId) : undefined;
                      const isFaultyOrPending =
                        asset &&
                        (asset.status === "FAULTY" ||
                          asset.status === "UNDER_REPAIR" ||
                          unverifiedSet.has(asset.id));

                      if (onlyFaulty && !isFaultyOrPending && !editing) {
                        return (
                          <div
                            key={`${rowIndex}:${colIndex}`}
                            className="h-10 w-12 shrink-0 rounded border border-border/30 bg-muted/10 opacity-30"
                          />
                        );
                      }

                      const isSelected = Boolean(
                        aId && selectedAssetIds.includes(aId)
                      );
                      const isSwapTarget =
                        swapSource?.rowIndex === rowIndex &&
                        swapSource?.colIndex === colIndex;

                      return (
                        <button
                          key={`${rowIndex}:${colIndex}`}
                          type="button"
                          title={asset ? `${asset.assetCode} (${asset.status})` : ""}
                          onMouseDown={() => handleMouseDownCell(aId)}
                          onMouseEnter={() => handleMouseEnterCell(aId)}
                          onClick={() => handleCellClick(rowIndex, colIndex, aId)}
                          className={`flex h-10 w-12 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-medium transition ${getCellColorClass(
                            asset,
                            isSelected
                          )} ${isSwapTarget ? "ring-2 ring-primary" : ""}`}
                        >
                          {asset ? getShortAssetLabel(asset.assetCode) : "—"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <Card>
            <CardContent className="py-6 text-center text-sm text-muted-foreground">
              {t("noLayoutYet")}
            </CardContent>
          </Card>
        )
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {filteredListAssets.map((asset) => {
            const isSelected = selectedAssetIds.includes(asset.id);
            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => {
                  if (!permissions.canReport) return;
                  setSelectedAssetIds((prev) =>
                    prev.includes(asset.id)
                      ? prev.filter((id) => id !== asset.id)
                      : [...prev, asset.id]
                  );
                }}
                className={`min-h-11 rounded-md border px-2.5 py-2 text-left transition ${getCellColorClass(
                  asset,
                  isSelected
                )}`}
              >
                <div className="font-mono text-xs font-semibold">
                  {asset.assetCode}
                </div>
                <div className="truncate text-[11px] opacity-80">
                  {asset.status}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Danh sách báo cáo chờ xử lý của phòng */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("pendingReportsTitle", { count: pendingReports.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendingReports.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noPendingReports")}</p>
          ) : (
            <div className="space-y-2">
              {pendingReports.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium">{r.issueType.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      ({r.items.length})
                    </span>
                    {r.description ? (
                      <p className="text-xs text-muted-foreground">{r.description}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">
                      {tFaults(`trust.${r.trust}` as const)}
                    </Badge>
                    <Badge variant="secondary">
                      {tFaults(`status.${r.status}` as const)}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
