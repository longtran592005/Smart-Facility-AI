import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export default async function PurposesPage() {
  const user = await requireAuthenticatedUser();
  const t = await getTranslations("allocations");
  const purposes = await prisma.allocationPurpose.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { sortOrder: "asc" },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("purposesTitle")}</h1>
      <div className="space-y-2">
        {purposes.map((p) => (
          <Card key={p.id}>
            <CardContent className="flex items-center justify-between pt-4 text-sm">
              <div>
                <span className="font-mono text-xs text-muted-foreground">
                  {p.code}
                </span>{" "}
                — <span className="font-medium">{p.name}</span>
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
