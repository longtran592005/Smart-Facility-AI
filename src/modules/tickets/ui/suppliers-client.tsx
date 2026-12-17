"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, Clock, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  updateSlaPolicyAction,
  upsertSupplierAction,
} from "@/modules/tickets/actions";

interface SuppliersClientProps {
  suppliers: Array<{
    id: string;
    name: string;
    contactInfo: string | null;
    notes: string | null;
    isActive: boolean;
  }>;
  slaPolicies: Array<{
    id: string;
    code: string;
    name: string;
    targetHours: number | null;
  }>;
  canManageSuppliers: boolean;
  canManageSla: boolean;
}

export function SuppliersClient({
  suppliers,
  slaPolicies,
  canManageSuppliers,
  canManageSla,
}: SuppliersClientProps) {
  const t = useTranslations("tickets");
  const router = useRouter();

  const [name, setName] = useState("");
  const [contactInfo, setContactInfo] = useState("");
  const [notes, setNotes] = useState("");
  const [slaInputs, setSlaInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      slaPolicies.map((p) => [
        p.id,
        p.targetHours !== null ? String(p.targetHours) : "",
      ])
    )
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAddSupplier(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await upsertSupplierAction({
      name: name.trim(),
      contactInfo: contactInfo.trim(),
      notes: notes.trim(),
      isActive: true,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setName("");
    setContactInfo("");
    setNotes("");
    router.refresh();
  }

  async function handleSaveSla(priorityId: string) {
    setBusy(true);
    setErrorMsg(null);
    const raw = slaInputs[priorityId]?.trim() ?? "";
    const hours = raw === "" ? null : Number(raw);
    const res = await updateSlaPolicyAction({
      priorityId,
      targetHours: hours,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("suppliersTitle")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("suppliersDescription")}
        </p>
      </div>

      {errorMsg ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {/* Chính sách SLA */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-primary" />
            SLA
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {slaPolicies.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm"
            >
              <div>
                <span className="font-medium">{p.name}</span>
                {p.targetHours === null ? (
                  <p className="text-xs text-muted-foreground">
                    {t("slaUnconfigured")}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canManageSla}
                  placeholder={t("slaHoursLabel")}
                  value={slaInputs[p.id] ?? ""}
                  onChange={(e) =>
                    setSlaInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                  }
                  className="h-8 w-28"
                />
                {canManageSla ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleSaveSla(p.id)}
                  >
                    {t("saveSla")}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Nhà cung cấp */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-primary" />
            {t("suppliersTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {canManageSuppliers ? (
            <form
              onSubmit={handleAddSupplier}
              className="grid grid-cols-1 gap-2 sm:grid-cols-4"
            >
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tên nhà cung cấp..."
                minLength={2}
              />
              <Input
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="Điện thoại / Email..."
              />
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi chú..."
              />
              <Button type="submit" disabled={busy || name.trim().length < 2}>
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-1 h-4 w-4" />
                )}
                Thêm
              </Button>
            </form>
          ) : null}

          <div className="space-y-2">
            {suppliers.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2.5 text-sm"
              >
                <div>
                  <span className="font-medium">{s.name}</span>
                  {s.contactInfo ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {s.contactInfo}
                    </span>
                  ) : null}
                </div>
                <Badge variant={s.isActive ? "secondary" : "outline"}>
                  {s.isActive ? "Đang hoạt động" : "Ngừng dùng"}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
