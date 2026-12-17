"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, Trash2, Wrench } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface IssueTypeOption {
  id: string;
  code: string;
  name: string;
}

interface CategoryOption {
  id: string;
  code: string;
  name: string;
  trackingMode: "SERIALIZED" | "BULK";
}

interface RoomAssetOption {
  id: string;
  assetCode: string;
  name: string;
  status: string;
}

interface UploadedAttachment {
  id: string;
  blobUrl: string;
  sizeBytes: number;
  contentType: "image/jpeg" | "image/png" | "image/webp";
}

interface PublicFaultFormProps {
  kind: "ASSET" | "LOCATION";
  locationId: string;
  asset?: { id: string; assetCode: string; name: string };
  categories?: CategoryOption[];
  roomAssets?: RoomAssetOption[];
  issueTypes: IssueTypeOption[];
  isAuthenticated: boolean;
}

/**
 * Nén ảnh ở trình duyệt xuống cạnh dài <= 1280px và <= ~200KB trước khi tải lên.
 */
async function compressImageInBrowser(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1280;
  let { width, height } = bitmap;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const targetBytes = 200 * 1024;
  let quality = 0.82;
  let blob: Blob | null = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob || blob.size <= targetBytes) break;
    quality -= 0.16;
  }

  if (!blob) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
    type: "image/jpeg",
  });
}

export function PublicFaultForm({
  kind,
  locationId,
  asset,
  categories = [],
  roomAssets = [],
  issueTypes,
  isAuthenticated,
}: PublicFaultFormProps) {
  const t = useTranslations("maintenance");
  const tQr = useTranslations("publicQr");

  const maxAttachments = isAuthenticated ? 3 : 1;
  const [issueTypeId, setIssueTypeId] = useState<string>(issueTypes[0]?.id ?? "");
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>(
    asset ? [asset.id] : []
  );
  const [selectedBulkCategoryId, setSelectedBulkCategoryId] = useState<string>(
    categories.find((c) => c.trackingMode === "BULK")?.id ?? ""
  );
  const [bulkQuantity, setBulkQuantity] = useState<number>(1);
  const [description, setDescription] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`
  );
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<{
    trust: string;
    deduplicated: boolean;
    corroborated: boolean;
    thresholdAlert: boolean;
    availableCount: number | null;
  } | null>(null);

  const bulkCategories = categories.filter((c) => c.trackingMode === "BULK");

  function toggleAssetId(id: string) {
    setSelectedAssetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (attachments.length >= maxAttachments) return;

    setErrorMsg(null);
    setUploading(true);
    try {
      const compressed = await compressImageInBrowser(file);
      const formData = new FormData();
      formData.append("file", compressed);
      formData.append("locationId", locationId);

      const res = await fetch("/api/public/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as UploadedAttachment & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error ?? t("uploadNotConfigured"));
        return;
      }
      setAttachments((prev) => [
        ...prev,
        {
          id: json.id,
          blobUrl: json.blobUrl,
          sizeBytes: json.sizeBytes,
          contentType: json.contentType,
        },
      ]);
    } catch {
      setErrorMsg(t("uploadNotConfigured"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const payload = {
        locationId,
        issueTypeId,
        description,
        assetIds: kind === "ASSET" && asset ? [asset.id] : selectedAssetIds,
        bulkItems:
          kind === "LOCATION" &&
          selectedAssetIds.length === 0 &&
          selectedBulkCategoryId
            ? [{ categoryId: selectedBulkCategoryId, quantity: bulkQuantity }]
            : [],
        attachmentIds: attachments.map((a) => a.id),
        idempotencyKey,
        source: "QR" as const,
        honeypot,
      };

      const res = await fetch("/api/public/faults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? "Không thể gửi báo cáo sự cố.");
        return;
      }
      setResultInfo({
        trust: json.trust,
        deduplicated: Boolean(json.deduplicated),
        corroborated: Boolean(json.corroborated),
        thresholdAlert: Boolean(json.thresholdAlert),
        availableCount: json.availableCount ?? null,
      });
    } catch {
      setErrorMsg("Lỗi kết nối khi gửi báo cáo sự cố.");
    } finally {
      setSubmitting(false);
    }
  }

  if (resultInfo) {
    return (
      <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
        <div className="flex items-start gap-2 text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">
              {resultInfo.deduplicated
                ? t("successDeduplicated")
                : resultInfo.corroborated
                ? t("successCorroborated")
                : resultInfo.trust === "VERIFIED"
                ? t("successVerified")
                : t("successAnonymous")}
            </p>
            {resultInfo.thresholdAlert && resultInfo.availableCount !== null ? (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                {t("thresholdAlertNotice", { available: resultInfo.availableCount })}
              </p>
            ) : null}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => {
            setResultInfo(null);
            setDescription("");
            setAttachments([]);
            setIdempotencyKey(
              typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `${Date.now()}_${Math.random().toString(36).slice(2)}`
            );
          }}
        >
          {t("reportAnother")}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Honeypot ẩn chống bot tự động */}
      <input
        type="text"
        name="website"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />

      {kind === "LOCATION" ? (
        <div className="space-y-3">
          {roomAssets.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("selectAssetsHint")}
              </p>
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-border p-2">
                {roomAssets.map((a) => {
                  const selected = selectedAssetIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleAssetId(a.id)}
                      className={`min-h-8 rounded-md border px-2.5 py-1 font-mono text-xs transition ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card hover:bg-accent"
                      }`}
                    >
                      {a.assetCode}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {selectedAssetIds.length === 0 && bulkCategories.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("selectBulkCategory")}
                </label>
                <select
                  value={selectedBulkCategoryId}
                  onChange={(e) => setSelectedBulkCategoryId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {bulkCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("bulkQuantityLabel")}
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={bulkQuantity}
                  onChange={(e) =>
                    setBulkQuantity(Math.max(1, Number(e.target.value) || 1))
                  }
                />
              </div>
            </div>
          ) : null}

          {roomAssets.length === 0 && bulkCategories.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("noAssetsInRoom")}</p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">
          {t("issueTypeLabel")}
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {issueTypes.map((it) => {
            const active = issueTypeId === it.id;
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => setIssueTypeId(it.id)}
                className={`min-h-10 rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-input bg-card hover:bg-accent"
                }`}
              >
                {it.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">
          {t("descriptionLabel")}
        </label>
        <textarea
          rows={2}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("descriptionPlaceholder")}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            {t("attachmentLabel", { max: maxAttachments })}
          </span>
          {attachments.length < maxAttachments ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium hover:bg-accent">
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" />
              )}
              <span>{uploading ? t("compressing") : t("chooseImage")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={uploading}
                className="hidden"
              />
            </label>
          ) : null}
        </div>
        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <div
                key={att.blobUrl}
                className="flex items-center gap-2 rounded-md border border-border bg-secondary/40 px-2 py-1 text-xs"
              >
                <span>
                  Ảnh #{idx + 1} ({Math.round(att.sizeBytes / 1024)}KB)
                </span>
                <button
                  type="button"
                  aria-label={t("removeAttachment")}
                  onClick={() =>
                    setAttachments((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="text-destructive hover:opacity-80"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {errorMsg ? (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{errorMsg}</p>
        </div>
      ) : null}

      <Button
        type="submit"
        disabled={submitting || uploading || !issueTypeId}
        className="h-10 w-full gap-2"
      >
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Wrench className="h-4 w-4" />
        )}
        {submitting ? t("submitting") : tQr("reportFaultButton")}
      </Button>
    </form>
  );
}
