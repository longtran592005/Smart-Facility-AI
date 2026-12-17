"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { decideRoomRequestAction } from "@/modules/allocations/actions";

interface RoomRequestRow {
  id: string;
  title: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  startsAt: string;
  endsAt: string;
  decisionReason: string | null;
  requester: { id: string; name: string };
  party: { name: string };
  purpose: { name: string };
  preferredLocation: { id: string; code: string; name: string } | null;
}

export function RoomRequestsClient({
  requests,
  rooms,
  canApprove,
  currentUserId,
}: {
  requests: RoomRequestRow[];
  rooms: Array<{ id: string; code: string; name: string }>;
  canApprove: boolean;
  currentUserId: string;
}) {
  const t = useTranslations("allocations");
  const router = useRouter();
  const [selectedRoomByReq, setSelectedRoomByReq] = useState<
    Record<string, string>
  >({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleDecide(
    requestId: string,
    decision: "APPROVED" | "REJECTED" | "CANCELLED",
    fallbackLocId?: string
  ) {
    setErrorMsg(null);
    const res = await decideRoomRequestAction({
      requestId,
      decision,
      targetLocationId: selectedRoomByReq[requestId] || fallbackLocId,
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("requestsTitle")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("requestsDescription")}
        </p>
      </div>

      {errorMsg ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      <div className="space-y-2">
        {requests.map((r) => (
          <Card key={r.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.title}</span>
                  <Badge variant="outline">{r.party.name}</Badge>
                  <Badge variant="secondary">{r.status}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {r.requester.name} •{" "}
                  {r.preferredLocation
                    ? `Mong muốn: ${r.preferredLocation.code}`
                    : "Chưa chọn phòng"}{" "}
                  • {new Date(r.startsAt).toLocaleString("vi-VN")} →{" "}
                  {new Date(r.endsAt).toLocaleTimeString("vi-VN")}
                </p>
              </div>

              {r.status === "PENDING" ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canApprove ? (
                    <>
                      <select
                        value={
                          selectedRoomByReq[r.id] ??
                          r.preferredLocation?.id ??
                          ""
                        }
                        onChange={(e) =>
                          setSelectedRoomByReq((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        className="h-8 rounded border border-input bg-background px-2 text-xs"
                      >
                        <option value="">-- Chọn phòng duyệt --</option>
                        {rooms.map((rm) => (
                          <option key={rm.id} value={rm.id}>
                            {rm.code}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          handleDecide(
                            r.id,
                            "APPROVED",
                            r.preferredLocation?.id
                          )
                        }
                      >
                        <Check className="mr-1 h-3.5 w-3.5" />
                        {t("approve")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => handleDecide(r.id, "REJECTED")}
                      >
                        <X className="mr-1 h-3.5 w-3.5" />
                        {t("reject")}
                      </Button>
                    </>
                  ) : null}
                  {r.requester.id === currentUserId ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleDecide(r.id, "CANCELLED")}
                    >
                      {t("cancel")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
