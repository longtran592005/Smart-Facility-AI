"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createTicketAction } from "@/modules/tickets/actions";

interface TicketRow {
  id: string;
  code: string;
  title: string;
  priority: string;
  status: string;
  dueAt: string | null;
  createdAt: string;
  location: { id: string; code: string; name: string };
  assignedTo: { id: string; name: string } | null;
  itemCount: number;
  totalCost: string;
}

interface TicketsListClientProps {
  tickets: TicketRow[];
  total: number;
  page: number;
  pageSize: number;
  locations: Array<{ id: string; code: string; name: string }>;
  priorities: Array<{ code: string; name: string }>;
  canCreate: boolean;
  initialFilters: {
    status?: string;
    priority?: string;
    locationId?: string;
    mineOnly?: boolean;
    overdueOnly?: boolean;
  };
}

export function TicketsListClient({
  tickets,
  total,
  page,
  pageSize,
  locations,
  priorities,
  canCreate,
  initialFilters,
}: TicketsListClientProps) {
  const t = useTranslations("tickets");
  const router = useRouter();

  const [status, setStatus] = useState(initialFilters.status ?? "");
  const [priority, setPriority] = useState(initialFilters.priority ?? "");
  const [locationId, setLocationId] = useState(initialFilters.locationId ?? "");
  const [mineOnly, setMineOnly] = useState(Boolean(initialFilters.mineOnly));
  const [overdueOnly, setOverdueOnly] = useState(
    Boolean(initialFilters.overdueOnly)
  );

  // Tạo phiếu tay
  const [newLocId, setNewLocId] = useState(locations[0]?.id ?? "");
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState("NORMAL");
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const nowMs = new Date().getTime();

  function applyFilters(nextPage = 1) {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (priority) params.set("priority", priority);
    if (locationId) params.set("locationId", locationId);
    if (mineOnly) params.set("mine", "1");
    if (overdueOnly) params.set("overdue", "1");
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    router.push(qs ? `/tickets?${qs}` : "/tickets");
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!newLocId || !newTitle.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    const res = await createTicketAction({
      locationId: newLocId,
      faultReportIds: [],
      title: newTitle.trim(),
      description: "",
      priority: newPriority,
      assetIds: [],
      bulkItems: [],
    });
    setCreating(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.push(`/tickets/${res.ticketId}`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {canCreate ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4 text-primary" />
              {t("createTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreate}
              className="grid grid-cols-1 gap-2 sm:grid-cols-4"
            >
              <select
                value={newLocId}
                onChange={(e) => setNewLocId(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code} — {loc.name}
                  </option>
                ))}
              </select>
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Tiêu đề sự cố cần sửa..."
                minLength={3}
                maxLength={200}
              />
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {priorities.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
              <Button
                type="submit"
                disabled={creating || !newLocId || newTitle.trim().length < 3}
                className="gap-1.5"
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {creating ? t("creating") : t("createButton")}
              </Button>
            </form>
            {errorMsg ? (
              <p className="mt-2 text-xs text-destructive">{errorMsg}</p>
            ) : null}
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
            <option value="">--</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.code}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">{t("allStatuses")}</option>
            {(
              [
                "NEW",
                "ASSIGNED",
                "IN_PROGRESS",
                "WAITING_PARTS",
                "DONE",
                "ACCEPTED",
                "CANCELLED",
              ] as const
            ).map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}` as const)}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">{t("allPriorities")}</option>
            {priorities.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>

          <label className="flex h-9 items-center gap-2 rounded-md border border-input px-2.5 text-xs">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
            />
            <span>{t("mineOnly")}</span>
          </label>

          <label className="flex h-9 items-center gap-2 rounded-md border border-input px-2.5 text-xs">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
            />
            <span>{t("overdueOnly")}</span>
          </label>

          <Button type="button" onClick={() => applyFilters(1)}>
            Lọc
          </Button>
        </CardContent>
      </Card>

      {tickets.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {t("noTickets")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {tickets.map((tk) => {
            const isOverdue =
              tk.dueAt &&
              new Date(tk.dueAt).getTime() < nowMs &&
              tk.status !== "DONE" &&
              tk.status !== "ACCEPTED" &&
              tk.status !== "CANCELLED";

            return (
              <Card key={tk.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-primary">
                        {tk.code}
                      </span>
                      <span className="text-sm font-medium">{tk.title}</span>
                      <Badge variant="outline">
                        {t(`priority.${tk.priority}` as const)}
                      </Badge>
                      <Badge variant="secondary">
                        {t(`status.${tk.status}` as const)}
                      </Badge>
                      {isOverdue ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-destructive/50 text-destructive"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {t("overdueBadge")}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {tk.location.code} •{" "}
                      {tk.assignedTo ? tk.assignedTo.name : t("unassigned")} •{" "}
                      {tk.itemCount} hạng mục •{" "}
                      {Number(tk.totalCost).toLocaleString("vi-VN")} đ
                    </p>
                  </div>
                  <Link
                    href={`/tickets/${tk.id}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
                  >
                    {t("openDetail")}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Trang {page} / {totalPages} (Tổng {total})
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => applyFilters(page - 1)}
          >
            Trước
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => applyFilters(page + 1)}
          >
            Sau
          </Button>
        </div>
      </div>
    </div>
  );
}
