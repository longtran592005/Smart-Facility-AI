"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, ExternalLink, Layers, Loader2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  manageFaultReportAction,
  resolveFaultGroupAction,
} from "@/modules/maintenance/actions";

interface FaultReportRow {
  id: string;
  locationId: string;
  trust: "VERIFIED" | "UNVERIFIED" | "CORROBORATED" | "REJECTED";
  status: "NEW" | "ACKNOWLEDGED" | "FIXED" | "REJECTED";
  source: string;
  description: string;
  resolutionNote: string | null;
  createdAt: string;
  location: { id: string; code: string; name: string };
  issueType: { id: string; code: string; name: string };
  reporter: { id: string; name: string; email: string } | null;
  items: Array<{
    id: string;
    quantity: number;
    asset: { id: string; assetCode: string; name: string; status: string } | null;
    category: { id: string; code: string; name: string };
  }>;
  attachments: Array<{ id: string; blobUrl: string; sizeBytes: number }>;
}

interface GroupSummaryRow {
  groupId: string;
  groupName: string;
  locationId: string;
  locationCode: string;
  assetCount: number;
  reportIds: string[];
}

interface FaultsManagerProps {
  reports: FaultReportRow[];
  total: number;
  page: number;
  pageSize: number;
  groupSummaries: GroupSummaryRow[];
  locations: Array<{ id: string; code: string; name: string }>;
  canManage: boolean;
  initialFilters: {
    locationId?: string;
    status?: string;
    trust?: string;
    fromDate?: string;
    toDate?: string;
  };
}

export function FaultsManager({
  reports,
  total,
  page,
  pageSize,
  groupSummaries,
  locations,
  canManage,
  initialFilters,
}: FaultsManagerProps) {
  const t = useTranslations("faults");
  const router = useRouter();

  const [locationId, setLocationId] = useState(initialFilters.locationId ?? "");
  const [status, setStatus] = useState(initialFilters.status ?? "");
  const [trust, setTrust] = useState(initialFilters.trust ?? "");
  const [fromDate, setFromDate] = useState(initialFilters.fromDate ?? "");
  const [toDate, setToDate] = useState(initialFilters.toDate ?? "");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function applyFilters(nextPage = 1) {
    const params = new URLSearchParams();
    if (locationId) params.set("locationId", locationId);
    if (status) params.set("status", status);
    if (trust) params.set("trust", trust);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    router.push(qs ? `/faults?${qs}` : "/faults");
  }

  async function handleAction(
    reportId: string,
    action: "ACKNOWLEDGE" | "REJECT" | "FIX" | "CORROBORATE"
  ) {
    setBusyId(reportId);
    setErrorMsg(null);
    const res = await manageFaultReportAction({
      reportId,
      action,
      resolutionNote: notes[reportId],
    });
    setBusyId(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  async function handleResolveGroup(group: GroupSummaryRow) {
    setBusyId(group.groupId);
    setErrorMsg(null);
    const res = await resolveFaultGroupAction({
      reportIds: group.reportIds,
      action: "FIX",
      resolutionNote: `${group.locationCode} - ${group.groupName}`,
    });
    setBusyId(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {/* Cụm sự cố theo dãy/nhóm */}
      {groupSummaries.length > 0 ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Layers className="h-4 w-4 text-amber-600" />
              {t("groupSummaryTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {groupSummaries.map((g) => (
              <div
                key={`${g.locationId}:${g.groupId}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-2.5 text-sm"
              >
                <span className="font-medium">
                  {t("groupSummaryItem", {
                    locationCode: g.locationCode,
                    groupName: g.groupName,
                    count: g.assetCount,
                  })}
                </span>
                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === g.groupId}
                    onClick={() => handleResolveGroup(g)}
                    className="gap-1.5"
                  >
                    {busyId === g.groupId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCheck className="h-3.5 w-3.5" />
                    )}
                    {t("resolveGroupFix")}
                  </Button>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Bộ lọc */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-2 pt-4 sm:grid-cols-6">
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">{t("allLocations")}</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.code} — {loc.name}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">{t("allStatuses")}</option>
            <option value="NEW">{t("status.NEW")}</option>
            <option value="ACKNOWLEDGED">{t("status.ACKNOWLEDGED")}</option>
            <option value="FIXED">{t("status.FIXED")}</option>
            <option value="REJECTED">{t("status.REJECTED")}</option>
          </select>

          <select
            value={trust}
            onChange={(e) => setTrust(e.target.value)}
            className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">{t("allTrusts")}</option>
            <option value="VERIFIED">{t("trust.VERIFIED")}</option>
            <option value="UNVERIFIED">{t("trust.UNVERIFIED")}</option>
            <option value="CORROBORATED">{t("trust.CORROBORATED")}</option>
            <option value="REJECTED">{t("trust.REJECTED")}</option>
          </select>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <Button type="button" onClick={() => applyFilters(1)}>
            {t("filterButton")}
          </Button>
        </CardContent>
      </Card>

      {errorMsg ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {/* Danh sách báo cáo */}
      {reports.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {t("noReports")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => (
            <Card key={rep.id}>
              <CardContent className="space-y-3 pt-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/rooms/${rep.location.id}/seats`}
                        className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-primary hover:underline"
                      >
                        {rep.location.code}
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                      <span className="text-sm font-medium">{rep.issueType.name}</span>
                      <Badge variant="outline">{t(`trust.${rep.trust}` as const)}</Badge>
                      <Badge variant="secondary">
                        {t(`status.${rep.status}` as const)}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {rep.reporter ? rep.reporter.name : t("anonymousReporter")} •{" "}
                      {new Date(rep.createdAt).toLocaleString("vi-VN")}
                    </p>
                  </div>
                </div>

                {rep.description ? (
                  <p className="text-sm">{rep.description}</p>
                ) : null}

                <div className="flex flex-wrap gap-1.5">
                  {rep.items.slice(0, 20).map((item) => (
                    <Badge key={item.id} variant="outline" className="font-mono text-xs">
                      {item.asset
                        ? item.asset.assetCode
                        : `${item.category.name} × ${item.quantity}`}
                    </Badge>
                  ))}
                  {rep.items.length > 20 ? (
                    <Badge variant="secondary">+{rep.items.length - 20}</Badge>
                  ) : null}
                </div>

                {rep.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {rep.attachments.map((att, idx) => (
                      <a
                        key={att.id}
                        href={att.blobUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary underline"
                      >
                        Ảnh #{idx + 1} ({Math.round(att.sizeBytes / 1024)}KB)
                      </a>
                    ))}
                  </div>
                ) : null}

                {rep.resolutionNote ? (
                  <p className="rounded bg-secondary/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                    {rep.resolutionNote}
                  </p>
                ) : null}

                {canManage && rep.status !== "FIXED" && rep.status !== "REJECTED" ? (
                  <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center">
                    <Input
                      value={notes[rep.id] ?? ""}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      placeholder={t("resolutionNotePlaceholder")}
                      className="sm:max-w-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {rep.trust === "UNVERIFIED" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === rep.id}
                          onClick={() => handleAction(rep.id, "CORROBORATE")}
                        >
                          {t("actions.corroborate")}
                        </Button>
                      ) : null}
                      {rep.status === "NEW" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === rep.id}
                          onClick={() => handleAction(rep.id, "ACKNOWLEDGE")}
                        >
                          {t("actions.acknowledge")}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === rep.id}
                        onClick={() => handleAction(rep.id, "FIX")}
                        className="gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t("actions.fix")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busyId === rep.id}
                        onClick={() => handleAction(rep.id, "REJECT")}
                        className="gap-1"
                      >
                        <X className="h-3.5 w-3.5" />
                        {t("actions.reject")}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Phân trang */}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{t("pagination", { page, totalPages, total })}</span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => applyFilters(page - 1)}
          >
            {t("prevPage")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => applyFilters(page + 1)}
          >
            {t("nextPage")}
          </Button>
        </div>
      </div>
    </div>
  );
}
