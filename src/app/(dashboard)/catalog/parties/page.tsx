import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can } from "@/modules/auth/service";
import { PartiesCatalogClient } from "@/modules/allocations/ui/parties-client";

export const dynamic = "force-dynamic";

export default async function PartiesPage() {
  const user = await requireAuthenticatedUser();
  const [canManage, parties, partyTypes] = await Promise.all([
    can(user, "party.manage", null),
    prisma.party.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { code: "asc" },
      include: { partyType: { select: { id: true, name: true } } },
    }),
    prisma.partyType.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return (
    <PartiesCatalogClient
      parties={parties}
      partyTypes={partyTypes}
      canManage={canManage}
    />
  );
}
