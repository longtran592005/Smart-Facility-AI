import { getTranslations } from "next-intl/server";
import { MapPin, ShieldCheck, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { resolveSelectedScopeLocation } from "@/modules/auth/scope-cookie";
import { getUserScope } from "@/modules/auth/service";
import { requireAuthenticatedUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const t = await getTranslations("dashboard");
  const user = await requireAuthenticatedUser();
  const [scope, resolvedScope] = await Promise.all([
    getUserScope(user),
    resolveSelectedScopeLocation(user),
  ]);
  const accessibleLocations = resolvedScope.selectedLocation
    ? resolvedScope.accessibleLocations.filter((loc) =>
        loc.path.startsWith(resolvedScope.selectedLocation!.path)
      )
    : resolvedScope.accessibleLocations;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-2">
        <Badge variant="secondary">{t("stageBadge")}</Badge>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground sm:text-base">{t("description")}</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center gap-3 space-y-0">
          <div className="rounded-md bg-primary/10 p-2 text-primary">
            <UserCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <CardTitle className="truncate">{user.name}</CardTitle>
            <CardDescription className="truncate">{user.email}</CardDescription>
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            {t("scopeCardTitle")}
          </CardTitle>
          {scope.pairs.length === 0 ? (
            <CardDescription>{t("scopeCardEmpty")}</CardDescription>
          ) : null}
        </CardHeader>
        {scope.pairs.length > 0 ? (
          <CardContent className="space-y-3">
            {scope.pairs.map((pair, idx) => (
              <div
                key={`${pair.roleId}-${pair.locationId ?? "org"}-${idx}`}
                className="flex flex-col justify-between gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold">{pair.roleName}</p>
                  <p className="text-xs text-muted-foreground">
                    Phạm vi:{" "}
                    {pair.locationId
                      ? `${pair.locationCode} — ${pair.locationName}`
                      : t("orgWideLabel")}
                  </p>
                </div>
                <Badge variant="outline">{pair.permissions.length} quyền</Badge>
              </div>
            ))}
          </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" />
            {t("accessibleLocationsTitle")} ({accessibleLocations.length})
          </CardTitle>
          {accessibleLocations.length === 0 ? (
            <CardDescription>{t("accessibleLocationsEmpty")}</CardDescription>
          ) : null}
        </CardHeader>
        {accessibleLocations.length > 0 ? (
          <CardContent>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {accessibleLocations.map((loc) => (
                <li
                  key={loc.id}
                  className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                >
                  <span className="truncate font-medium">
                    {loc.code} — {loc.name}
                  </span>
                  <Badge variant="secondary">{loc.status}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
