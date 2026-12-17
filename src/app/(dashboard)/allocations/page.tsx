import { getTranslations } from "next-intl/server";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { ASSET_STATUS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listScopedAllocations } from "@/modules/allocations/service";
import { AllocationsClient } from "@/modules/allocations/ui/allocations-client";

export const dynamic = "force-dynamic";

export default async function AllocationsPage() {
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  const [data, parties, purposes, portableAssets] = await Promise.all([
    listScopedAllocations(user),
    prisma.party.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.allocationPurpose.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.asset.findMany({
      where: {
        organizationId: user.organizationId,
        status: ASSET_STATUS.ACTIVE,
        category: { isPortable: true },
      },
      orderBy: { assetCode: "asc" },
      take: 100,
      select: { id: true, assetCode: true, name: true },
    }),
  ]);

  if (!data.canManage && !data.canRequest && data.rooms.length === 0) {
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

  return (
    <AllocationsClient
      allocations={data.allocations.map((a) => ({
        id: a.id,
        title: a.title,
        startsAt: a.startsAt.toISOString(),
        endsAt: a.endsAt.toISOString(),
        seriesId: a.seriesId,
        location: a.location,
        party: a.party,
        purpose: a.purpose,
      }))}
      rooms={data.rooms}
      parties={parties}
      purposes={purposes}
      portableAssets={portableAssets}
      canManage={data.canManage}
      canRequest={data.canRequest}
    />
  );
}
