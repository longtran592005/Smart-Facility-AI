"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, DollarSign, Loader2, MessageSquare, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  addTicketCommentAction,
  addTicketCostAction,
  assignTicketAction,
  transitionTicketStatusAction,
} from "@/modules/tickets/actions";

interface TicketItemRow {
  id: string;
  quantity: number;
  outcome: "PENDING" | "FIXED" | "DISPOSED" | "WAITING_PARTS";
  asset: { id: string; assetCode: string; name: string; status: string } | null;
  category: { id: string; code: string; name: string };
}

interface TicketDetailClientProps {
  ticket: {
    id: string;
    code: string;
    title: string;
    description: string;
    priority: string;
    status: string;
    dueAt: string | null;
    resolutionNote: string | null;
    location: { id: string; code: string; name: string };
    createdBy: { id: string; name: string };
    assignedTo: { id: string; name: string } | null;
    acceptedBy: { id: string; name: string } | null;
    items: TicketItemRow[];
    events: Array<{
      id: string;
      type: string;
      content: string;
      createdAt: string;
      actor: { id: string; name: string };
    }>;
    costs: Array<{
      id: string;
      kind: "LABOR" | "PARTS" | "OTHER";
      amount: string;
      description: string;
      createdAt: string;
      supplier: { id: string; name: string } | null;
      createdBy: { id: string; name: string };
    }>;
    attachments: Array<{ id: string; blobUrl: string; sizeBytes: number }>;
  };
  totalCost: string;
  technicians: Array<{ id: string; name: string; email: string }>;
  suppliers: Array<{ id: string; name: string }>;
  permissions: {
    canAssign: boolean;
    canWork: boolean;
    canAccept: boolean;
    canCost: boolean;
  };
  currentUserId: string;
}

export function TicketDetailClient({
  ticket,
  totalCost,
  technicians,
  suppliers,
  permissions,
  currentUserId,
}: TicketDetailClientProps) {
  const t = useTranslations("tickets");
  const router = useRouter();

  const [assigneeId, setAssigneeId] = useState(
    ticket.assignedTo?.id ?? technicians[0]?.id ?? ""
  );
  const [statusNote, setStatusNote] = useState("");
  const [outcomes, setOutcomes] = useState<
    Record<string, "PENDING" | "FIXED" | "DISPOSED" | "WAITING_PARTS">
  >(() =>
    Object.fromEntries(ticket.items.map((it) => [it.id, it.outcome]))
  );
  const [comment, setComment] = useState("");
  const [costKind, setCostKind] = useState<"LABOR" | "PARTS" | "OTHER">("PARTS");
  const [costAmount, setCostAmount] = useState("");
  const [costSupplierId, setCostSupplierId] = useState("");
  const [costDesc, setCostDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isWorkerOrAssigner =
    (permissions.canWork && ticket.assignedTo?.id === currentUserId) ||
    permissions.canAssign;

  async function handleAssign() {
    if (!assigneeId) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await assignTicketAction({
      ticketId: ticket.id,
      assigneeId,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  async function handleTransition(
    toStatus:
      | "IN_PROGRESS"
      | "WAITING_PARTS"
      | "DONE"
      | "ACCEPTED"
      | "CANCELLED"
  ) {
    setBusy(true);
    setErrorMsg(null);
    const res = await transitionTicketStatusAction({
      ticketId: ticket.id,
      toStatus,
      note: statusNote.trim() || undefined,
      itemOutcomes:
        toStatus === "DONE"
          ? Object.entries(outcomes).map(([itemId, outcome]) => ({
              itemId,
              outcome,
            }))
          : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setStatusNote("");
    router.refresh();
  }

  async function handleComment(e: FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await addTicketCommentAction({
      ticketId: ticket.id,
      content: comment.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setComment("");
    router.refresh();
  }

  async function handleAddCost(e: FormEvent) {
    e.preventDefault();
    const num = Number(costAmount);
    if (!Number.isInteger(num) || num < 0) {
      setErrorMsg("Số tiền phải là số nguyên không âm.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const res = await addTicketCostAction({
      ticketId: ticket.id,
      kind: costKind,
      amount: num,
      supplierId: costSupplierId || null,
      description: costDesc.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setCostAmount("");
    setCostDesc("");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-xl font-semibold text-primary">
              {ticket.code}
            </h1>
            <Badge variant="outline">
              {t(`priority.${ticket.priority}` as const)}
            </Badge>
            <Badge variant="secondary">
              {t(`status.${ticket.status}` as const)}
            </Badge>
          </div>
          <p className="text-base font-medium">{ticket.title}</p>
          <p className="text-xs text-muted-foreground">
            {ticket.location.code} — {ticket.location.name} •{" "}
            {ticket.dueAt
              ? `SLA: ${new Date(ticket.dueAt).toLocaleString("vi-VN")}`
              : t("noSlaConfigured")}
          </p>
        </div>
      </div>

      {errorMsg ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {/* Phân công & chuyển trạng thái */}
      <Card>
        <CardContent className="space-y-3 pt-4">
          {permissions.canAssign &&
          ticket.status !== "DONE" &&
          ticket.status !== "ACCEPTED" &&
          ticket.status !== "CANCELLED" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t("assignLabel")}:
              </span>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {technicians.map((tech) => (
                  <option key={tech.id} value={tech.id}>
                    {tech.name} ({tech.email})
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                disabled={busy || !assigneeId}
                onClick={handleAssign}
                className="gap-1.5"
              >
                <UserPlus className="h-4 w-4" />
                {t("assignButton")}
              </Button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              placeholder="Ghi chú chuyển trạng thái / nghiệm thu..."
              className="sm:max-w-md"
            />
            <div className="flex flex-wrap gap-1.5">
              {isWorkerOrAssigner && ticket.status === "ASSIGNED" ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => handleTransition("IN_PROGRESS")}
                >
                  {t("actions.start")}
                </Button>
              ) : null}
              {isWorkerOrAssigner && ticket.status === "IN_PROGRESS" ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleTransition("WAITING_PARTS")}
                  >
                    {t("actions.waitingParts")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => handleTransition("DONE")}
                  >
                    {t("actions.done")}
                  </Button>
                </>
              ) : null}
              {isWorkerOrAssigner && ticket.status === "WAITING_PARTS" ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => handleTransition("IN_PROGRESS")}
                >
                  {t("actions.resume")}
                </Button>
              ) : null}
              {permissions.canAccept && ticket.status === "DONE" ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => handleTransition("ACCEPTED")}
                    className="gap-1"
                  >
                    <Check className="h-4 w-4" />
                    {t("actions.accept")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleTransition("IN_PROGRESS")}
                  >
                    {t("actions.rejectAccept")}
                  </Button>
                </>
              ) : null}
              {permissions.canAssign &&
              (ticket.status === "NEW" ||
                ticket.status === "ASSIGNED" ||
                ticket.status === "IN_PROGRESS" ||
                ticket.status === "WAITING_PARTS") ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => handleTransition("CANCELLED")}
                >
                  {t("actions.cancel")}
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Thiết bị / Hạng mục */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("itemsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {ticket.items.map((it) => (
            <div
              key={it.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm"
            >
              <div>
                {it.asset ? (
                  <Link
                    href={`/assets/${it.asset.id}`}
                    className="font-mono font-semibold text-primary hover:underline"
                  >
                    {it.asset.assetCode}
                  </Link>
                ) : (
                  <span>
                    {it.category.name} × {it.quantity}
                  </span>
                )}
              </div>
              {ticket.status === "IN_PROGRESS" && isWorkerOrAssigner ? (
                <select
                  value={outcomes[it.id] ?? it.outcome}
                  onChange={(e) =>
                    setOutcomes((prev) => ({
                      ...prev,
                      [it.id]: e.target.value as TicketItemRow["outcome"],
                    }))
                  }
                  className="h-8 rounded border border-input bg-background px-2 text-xs"
                >
                  {(["PENDING", "FIXED", "DISPOSED", "WAITING_PARTS"] as const).map(
                    (o) => (
                      <option key={o} value={o}>
                        {t(`outcomes.${o}` as const)}
                      </option>
                    )
                  )}
                </select>
              ) : (
                <Badge variant="outline">
                  {t(`outcomes.${it.outcome}` as const)}
                </Badge>
              )}
            </div>
          ))}
          {ticket.attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-2">
              {ticket.attachments.map((att, idx) => (
                <a
                  key={att.id}
                  href={att.blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-primary underline"
                >
                  Ảnh báo hỏng #{idx + 1}
                </a>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Chi phí */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-1.5 text-base">
              <DollarSign className="h-4 w-4 text-primary" />
              {t("costsTitle")}
            </CardTitle>
            <Badge variant="secondary">
              {t("totalCost", {
                amount: `${Number(totalCost).toLocaleString("vi-VN")} đ`,
              })}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {permissions.canCost ? (
            <form
              onSubmit={handleAddCost}
              className="grid grid-cols-1 gap-2 sm:grid-cols-5"
            >
              <select
                value={costKind}
                onChange={(e) =>
                  setCostKind(e.target.value as "LABOR" | "PARTS" | "OTHER")
                }
                className="flex h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="PARTS">{t("costKinds.PARTS")}</option>
                <option value="LABOR">{t("costKinds.LABOR")}</option>
                <option value="OTHER">{t("costKinds.OTHER")}</option>
              </select>
              <Input
                type="number"
                min={0}
                step={1000}
                value={costAmount}
                onChange={(e) => setCostAmount(e.target.value)}
                placeholder="Số tiền (VND)"
              />
              <select
                value={costSupplierId}
                onChange={(e) => setCostSupplierId(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">-- Nhà cung cấp --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Input
                value={costDesc}
                onChange={(e) => setCostDesc(e.target.value)}
                placeholder="Nội dung chi..."
              />
              <Button type="submit" size="sm" disabled={busy || !costAmount}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("addCost")}
              </Button>
            </form>
          ) : null}

          <div className="space-y-1.5">
            {ticket.costs.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between rounded border border-border px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold">
                    {t(`costKinds.${c.kind}` as const)}
                  </span>
                  {c.supplier ? ` • ${c.supplier.name}` : ""}
                  {c.description ? ` — ${c.description}` : ""}
                </div>
                <span className="font-mono font-semibold">
                  {Number(c.amount).toLocaleString("vi-VN")} đ
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Dòng thời gian & Bình luận */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5 text-base">
            <MessageSquare className="h-4 w-4 text-primary" />
            {t("timelineTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            {ticket.events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-md border border-border bg-secondary/20 px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {ev.actor.name}
                  </span>
                  <span>{new Date(ev.createdAt).toLocaleString("vi-VN")}</span>
                </div>
                <p className="mt-1">{ev.content}</p>
              </div>
            ))}
          </div>
          <form onSubmit={handleComment} className="flex gap-2">
            <Input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={t("commentPlaceholder")}
              maxLength={500}
            />
            <Button type="submit" size="sm" disabled={busy || !comment.trim()}>
              {t("addComment")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
