"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { upsertClassPeriodAction } from "@/modules/allocations/actions";

export function ClassPeriodsClient({
  periods,
  canManage,
}: {
  periods: Array<{
    id: string;
    periodNumber: number;
    name: string;
    startTime: string;
    endTime: string;
  }>;
  canManage: boolean;
}) {
  const t = useTranslations("allocations");
  const router = useRouter();
  const [periodNumber, setPeriodNumber] = useState(1);
  const [name, setName] = useState("Tiết 1");
  const [startTime, setStartTime] = useState("07:00");
  const [endTime, setEndTime] = useState("07:50");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const res = await upsertClassPeriodAction({
      periodNumber,
      name: name.trim(),
      startTime,
      endTime,
      isActive: true,
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("classPeriodsTitle")}</h1>
      {canManage ? (
        <Card>
          <CardContent className="pt-4">
            <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              <Input
                type="number"
                min={1}
                max={20}
                value={periodNumber}
                onChange={(e) => setPeriodNumber(Number(e.target.value) || 1)}
              />
              <Input value={name} onChange={(e) => setName(e.target.value)} />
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
              <Button type="submit">Lưu tiết học</Button>
            </form>
            {errorMsg ? <p className="mt-2 text-xs text-destructive">{errorMsg}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {periods.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {t("classPeriodsEmpty")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {periods.map((cp) => (
            <Card key={cp.id}>
              <CardContent className="flex items-center justify-between pt-4 text-sm">
                <span className="font-medium">
                  #{cp.periodNumber} — {cp.name}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {cp.startTime} → {cp.endTime}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
