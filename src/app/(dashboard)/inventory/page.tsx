import { getTranslations } from "next-intl/server";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can, scopedLocationFilter } from "@/modules/auth/service";
import { listScopedInventorySessions } from "@/modules/inventory/service";
import { InventoryListClient } from "@/modules/inventory/ui/inventory-list-client";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  const [data, canRead, canPerform, canManage, locationFilter] = await Promise.all([
    listScopedInventorySessions(user),
    can(user, "inventory.read", null),
    can(user, "inventory.perform", null),
    can(user, "inventory.manage", null),
    scopedLocationFilter(user),
  ]);

  if (!canRead && !canPerform && !canManage) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            {tCommon("noPermission")}
          </CardTitle>
        </CardHeader>
      </Card>
    );
  }

  const locations = await prisma.location.findMany({
    where: {
      organizationId: user.organizationId,
      AND: [locationFilter],
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });

  return (
    <InventoryListClient
      sessions={data.sessions.map((s) => ({
        id: s.id,
        status: s.status,
        note: s.note,
        createdAt: s.createdAt.toISOString(),
        location: s.location,
        createdBy: s.createdBy,
        recordCount: s._count.records,
      }))}
      locations={locations}
      canCreate={data.canCreate}
    />
  );
}
