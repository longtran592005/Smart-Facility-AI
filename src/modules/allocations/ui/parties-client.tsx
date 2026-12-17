"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { upsertPartyAction } from "@/modules/allocations/actions";

export function PartiesCatalogClient({
  parties,
  partyTypes,
  canManage,
}: {
  parties: Array<{
    id: string;
    code: string;
    name: string;
    headcount: number | null;
    isActive: boolean;
    partyType: { id: string; name: string };
  }>;
  partyTypes: Array<{ id: string; name: string }>;
  canManage: boolean;
}) {
  const t = useTranslations("allocations");
  const router = useRouter();
  const [partyTypeId, setPartyTypeId] = useState(partyTypes[0]?.id ?? "");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [headcount, setHeadcount] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const res = await upsertPartyAction({
      partyTypeId,
      code: code.trim(),
      name: name.trim(),
      headcount: headcount.trim() ? Number(headcount) : null,
      isActive: true,
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setCode("");
    setName("");
    setHeadcount("");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("partiesTitle")}</h1>
      {canManage ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Thêm đơn vị / lớp</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              <select
                value={partyTypeId}
                onChange={(e) => setPartyTypeId(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                {partyTypes.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.name}
                  </option>
                ))}
              </select>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Mã (VD: CNTT-K18A)"
                required
              />
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tên đơn vị / lớp"
                required
              />
              <Input
                type="number"
                min={1}
                value={headcount}
                onChange={(e) => setHeadcount(e.target.value)}
                placeholder="Sĩ số (tùy chọn)"
              />
              <Button type="submit">Thêm</Button>
            </form>
            {errorMsg ? <p className="mt-2 text-xs text-destructive">{errorMsg}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-2">
        {parties.map((p) => (
          <Card key={p.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4 text-sm">
              <div>
                <span className="font-mono font-semibold">{p.code}</span> — {p.name}
                <span className="ml-2 text-xs text-muted-foreground">
                  ({p.partyType.name}
                  {p.headcount ? `, ${p.headcount} người` : ""})
                </span>
              </div>
              <Badge variant={p.isActive ? "secondary" : "outline"}>
                {p.isActive ? "Hoạt động" : "Ngừng dùng"}
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
