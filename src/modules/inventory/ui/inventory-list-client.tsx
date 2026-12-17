"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, ExternalLink, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createInventorySessionAction } from "@/modules/inventory/actions";

interface SessionSummary {
  id: string;
  status: "OPEN" | "SUBMITTED" | "APPLIED" | "CANCELLED";
  note: string | null;
  createdAt: string;
  location: { id: string; code: string; name: string };
  createdBy: { id: string; name: string };
  recordCount: number;
}

interface InventoryListClientProps {
  sessions: SessionSummary[];
  locations: Array<{ id: string; code: string; name: string }>;
  canCreate: boolean;
}

export function InventoryListClient({
  sessions,
  locations,
  canCreate,
}: InventoryListClientProps) {
  const t = useTranslations("inventory");
  const router = useRouter();

  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setCreating(true);
    setErrorMsg(null);
    const res = await createInventorySessionAction({ locationId, note });
    setCreating(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.push(`/inventory/${res.sessionId}`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck className="h-4 w-4 text-primary" />
              {t("createTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreate}
              className="grid grid-cols-1 gap-3 sm:grid-cols-4"
            >
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-3 text-sm sm:col-span-2"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code} — {loc.name}
                  </option>
                ))}
              </select>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("notePlaceholder")}
                maxLength={500}
              />
              <Button
                type="submit"
                disabled={creating || !locationId}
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

      {sessions.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {t("noSessions")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {sessions.map((s) => (
            <Card key={s.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">
                      {s.location.code}
                    </span>
                    <span className="text-sm">{s.location.name}</span>
                    <Badge variant="secondary">
                      {t(`status.${s.status}` as const)}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {s.createdBy.name} • {s.recordCount} mục •{" "}
                    {new Date(s.createdAt).toLocaleString("vi-VN")}
                  </p>
                </div>
                <Link
                  href={`/inventory/${s.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-accent"
                >
                  {t("openDetail")}
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
