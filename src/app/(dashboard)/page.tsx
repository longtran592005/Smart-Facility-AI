import { useTranslations } from "next-intl";
import { FolderTree, Monitor, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function DashboardPage() {
  const t = useTranslations("dashboard");

  const modules = [
    { key: "locations", label: t("modules.locations"), icon: FolderTree },
    { key: "assets", label: t("modules.assets"), icon: Monitor },
    { key: "auth", label: t("modules.auth"), icon: ShieldCheck },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-2">
        <Badge variant="secondary">{t("stageBadge")}</Badge>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground sm:text-base">{t("description")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("scopeCardTitle")}</CardTitle>
          <CardDescription>{t("scopeCardEmpty")}</CardDescription>
        </CardHeader>
      </Card>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">{t("modulesTitle")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {modules.map((mod) => {
            const Icon = mod.icon;
            return (
              <Card key={mod.key}>
                <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                  <div className="rounded-md bg-primary/10 p-2 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-sm sm:text-base">{mod.label}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">src/modules/{mod.key}/</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
