import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { getAssetHistory, TicketServiceError } from "@/modules/tickets/service";

export const dynamic = "force-dynamic";

export default async function AssetHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireAuthenticatedUser();
  const t = await getTranslations("assetHistory");
  const tCommon = await getTranslations("common");

  let data: Awaited<ReturnType<typeof getAssetHistory>> | null = null;
  let errorMsg: string | null = null;

  try {
    data = await getAssetHistory(user, id);
  } catch (err) {
    errorMsg =
      err instanceof TicketServiceError ? err.message : tCommon("noPermission");
  }

  if (!data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            {errorMsg ?? tCommon("noPermission")}
          </CardTitle>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-mono text-xl font-semibold">
            {data.asset.assetCode} — {data.asset.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {data.asset.category.name} • {data.asset.location.code} (
            {data.asset.location.name})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">
            {t("faultCount", { count: data.faultCount })}
          </Badge>
          <Badge variant="outline">
            {t("totalCost", {
              amount: `${Number(data.totalCost).toLocaleString("vi-VN")} đ`,
            })}
          </Badge>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("ticketsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.ticketItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : (
            data.ticketItems.map((ti) => (
              <div
                key={ti.id}
                className="flex flex-wrap items-center justify-between rounded border border-border p-2 text-xs"
              >
                <Link
                  href={`/tickets/${ti.ticket.id}`}
                  className="font-mono font-semibold text-primary hover:underline"
                >
                  {ti.ticket.code} — {ti.ticket.title}
                </Link>
                <Badge variant="secondary">{ti.ticket.status}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("faultsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.faultItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : (
            data.faultItems.map((fi) => (
              <div
                key={fi.id}
                className="flex flex-wrap items-center justify-between rounded border border-border p-2 text-xs"
              >
                <span>
                  {fi.report.issueType.name} —{" "}
                  {new Date(fi.report.createdAt).toLocaleString("vi-VN")}
                </span>
                <Badge variant="outline">{fi.report.status}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("movementsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.movements.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : (
            data.movements.map((mv) => (
              <div
                key={mv.id}
                className="flex flex-wrap items-center justify-between rounded border border-border p-2 text-xs"
              >
                <span>
                  {mv.movementType} ({mv.fromLocation?.code ?? "-"} →{" "}
                  {mv.toLocation?.code ?? "-"}){" "}
                  {mv.reason ? `— ${mv.reason}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {mv.performedBy.name} •{" "}
                  {new Date(mv.createdAt).toLocaleString("vi-VN")}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
