"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  cancelAllocationAction,
  createAllocationAction,
  createRoomRequestAction,
  suggestRoomsAction,
} from "@/modules/allocations/actions";

interface AllocationRow {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  seriesId: string | null;
  location: { id: string; code: string; name: string };
  party: { id: string; code: string; name: string };
  purpose: { id: string; name: string };
}

interface AllocationsClientProps {
  allocations: AllocationRow[];
  rooms: Array<{ id: string; code: string; name: string; capacity: number | null }>;
  parties: Array<{ id: string; code: string; name: string }>;
  purposes: Array<{ id: string; code: string; name: string }>;
  portableAssets: Array<{ id: string; assetCode: string; name: string }>;
  canManage: boolean;
  canRequest: boolean;
}

export function AllocationsClient({
  allocations,
  rooms,
  parties,
  purposes,
  portableAssets,
  canManage,
  canRequest,
}: AllocationsClientProps) {
  const t = useTranslations("allocations");
  const router = useRouter();

  const [locationId, setLocationId] = useState(rooms[0]?.id ?? "");
  const [partyId, setPartyId] = useState(parties[0]?.id ?? "");
  const [purposeId, setPurposeId] = useState(purposes[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("07:00");
  const [endTime, setEndTime] = useState("09:30");
  const [isRecurring, setIsRecurring] = useState(false);
  const [weekCount, setWeekCount] = useState(10);
  const [skipConflicts, setSkipConflicts] = useState(false);
  const [selectedPortables, setSelectedPortables] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<
    Array<{
      locationId: string;
      code: string;
      name: string;
      score: number;
      reasons: string[];
      capacityWarning: string | null;
    }>
  >([]);
  const [previewInfo, setPreviewInfo] = useState<{
    validCount: number;
    conflicts: Array<{ localDateLabel: string; conflictParty: string }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function buildIsoRange() {
    const startsAt = `${date}T${startTime}:00+07:00`;
    const endsAt = `${date}T${endTime}:00+07:00`;
    return { startsAt, endsAt };
  }

  async function handleSuggest() {
    setBusy(true);
    setErrorMsg(null);
    const { startsAt, endsAt } = buildIsoRange();
    const res = await suggestRoomsAction({
      startsAt,
      endsAt,
      requiredCategories: [],
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setSuggestions(res.data.slice(0, 5));
  }

  async function handleCreate(e: FormEvent, previewOnly = false) {
    e.preventDefault();
    if (!locationId || !partyId || !purposeId || !title.trim()) return;
    setBusy(true);
    setErrorMsg(null);

    const { startsAt, endsAt } = buildIsoRange();
    const dayOfWeek = ((new Date(date).getDay() + 6) % 7) + 1;

    if (canManage) {
      const res = await createAllocationAction({
        locationId,
        partyId,
        purposeId,
        title: title.trim(),
        startsAt: isRecurring ? undefined : startsAt,
        endsAt: isRecurring ? undefined : endsAt,
        recurrence: isRecurring
          ? { dayOfWeek, startDate: date, startTime, endTime, weekCount }
          : undefined,
        skipConflicts,
        previewOnly,
        portableAssetIds: selectedPortables,
      });
      setBusy(false);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      if (previewOnly) {
        setPreviewInfo({
          validCount: res.data.validCount,
          conflicts: res.data.conflicts,
        });
        return;
      }
      setTitle("");
      setPreviewInfo(null);
      router.refresh();
      return;
    }

    if (canRequest) {
      const res = await createRoomRequestAction({
        partyId,
        purposeId,
        preferredLocationId: locationId,
        title: title.trim(),
        startsAt,
        endsAt,
        requiredCategories: [],
      });
      setBusy(false);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      router.push("/allocations/requests");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {canManage || canRequest ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4 text-primary" />
              {canManage ? t("createTitle") : t("requestTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={(e) => handleCreate(e, false)} className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.name}
                      {r.capacity ? ` (${r.capacity})` : ""}
                    </option>
                  ))}
                </select>
                <select
                  value={partyId}
                  onChange={(e) => setPartyId(e.target.value)}
                  className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
                <select
                  value={purposeId}
                  onChange={(e) => setPurposeId(e.target.value)}
                  className="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {purposes.map((pu) => (
                    <option key={pu.id} value={pu.id}>
                      {pu.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tên môn học / sự kiện..."
                  minLength={2}
                />
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
                <Input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>

              {canManage ? (
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isRecurring}
                      onChange={(e) => setIsRecurring(e.target.checked)}
                    />
                    <span>Lặp hằng tuần</span>
                  </label>
                  {isRecurring ? (
                    <div className="flex items-center gap-2">
                      <span>Số tuần:</span>
                      <Input
                        type="number"
                        min={1}
                        max={60}
                        value={weekCount}
                        onChange={(e) =>
                          setWeekCount(
                            Math.min(60, Math.max(1, Number(e.target.value) || 1))
                          )
                        }
                        className="h-8 w-20"
                      />
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={skipConflicts}
                          onChange={(e) => setSkipConflicts(e.target.checked)}
                        />
                        <span>Bỏ qua buổi trùng</span>
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {canManage && portableAssets.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Mượn kèm:</span>
                  {portableAssets.slice(0, 15).map((pa) => {
                    const active = selectedPortables.includes(pa.id);
                    return (
                      <button
                        key={pa.id}
                        type="button"
                        onClick={() =>
                          setSelectedPortables((prev) =>
                            prev.includes(pa.id)
                              ? prev.filter((x) => x !== pa.id)
                              : [...prev, pa.id]
                          )
                        }
                        className={`rounded border px-2 py-0.5 font-mono ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input bg-card"
                        }`}
                      >
                        {pa.assetCode}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={handleSuggest}
                  className="gap-1.5"
                >
                  <Sparkles className="h-4 w-4" />
                  {t("suggestButton")}
                </Button>
                {canManage ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || !title.trim()}
                    onClick={(e) => handleCreate(e, true)}
                  >
                    {t("previewButton")}
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || title.trim().length < 2}
                >
                  {busy ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : null}
                  {canManage ? t("saveButton") : t("requestTitle")}
                </Button>
              </div>
            </form>

            {previewInfo ? (
              <div className="rounded-md border border-border bg-secondary/30 p-2.5 text-xs">
                <p>
                  Hợp lệ: {previewInfo.validCount} buổi • Trùng:{" "}
                  {previewInfo.conflicts.length} buổi
                </p>
                {previewInfo.conflicts.map((c, idx) => (
                  <p key={idx} className="text-destructive">
                    - {c.localDateLabel}: trùng với {c.conflictParty}
                  </p>
                ))}
              </div>
            ) : null}

            {suggestions.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((sg) => (
                  <button
                    key={sg.locationId}
                    type="button"
                    onClick={() => setLocationId(sg.locationId)}
                    className="rounded-md border border-primary/40 bg-primary/5 px-2.5 py-1.5 text-left text-xs hover:bg-primary/10"
                  >
                    <div className="font-semibold">
                      {sg.code} (điểm {sg.score})
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {sg.capacityWarning ?? sg.reasons.join(", ")}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}

            {errorMsg ? (
              <p className="text-xs text-destructive">{errorMsg}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Danh sách lịch phân phòng */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="h-4 w-4 text-primary" />
            {t("weekMode")} ({allocations.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {allocations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            allocations.map((al) => (
              <div
                key={al.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="font-mono">
                      {al.location.code}
                    </Badge>
                    <span className="font-medium">{al.title}</span>
                    <Badge variant="secondary">{al.party.name}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {new Date(al.startsAt).toLocaleString("vi-VN")} →{" "}
                    {new Date(al.endsAt).toLocaleTimeString("vi-VN")} •{" "}
                    {al.purpose.name}
                  </p>
                </div>
                {canManage ? (
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await cancelAllocationAction({ allocationId: al.id });
                        router.refresh();
                      }}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      {t("cancelOne")}
                    </Button>
                    {al.seriesId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={async () => {
                          await cancelAllocationAction({
                            seriesId: al.seriesId!,
                          });
                          router.refresh();
                        }}
                      >
                        {t("cancelSeries")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
