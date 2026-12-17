import { ENTITY_TYPE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { resolveSelectedScopeLocation } from "@/modules/auth/scope-cookie";
import { getUserScope } from "@/modules/auth/service";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listLocationTree } from "@/modules/locations/service";
import { LocationTreeManager } from "@/modules/locations/ui/location-tree-manager";

export const dynamic = "force-dynamic";

export default async function LocationsPage() {
  const user = await requireAuthenticatedUser();
  const [selectedScope, scope] = await Promise.all([
    resolveSelectedScopeLocation(user),
    getUserScope(user),
  ]);

  const canManage = scope.pairs.some((pair) => pair.permissions.includes("location.manage"));

  const [locations, locationTypes, roomTypes, statuses, roomTemplates] = await Promise.all([
    listLocationTree(user, {
      selectedLocationPath: selectedScope.selectedLocation?.path ?? null,
    }),
    prisma.locationType.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { levelOrder: "asc" },
      select: { id: true, code: true, name: true, levelOrder: true },
    }),
    prisma.roomType.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.systemStatus.findMany({
      where: {
        organizationId: user.organizationId,
        entityType: ENTITY_TYPE.LOCATION,
        isActive: true,
      },
      orderBy: { sortOrder: "asc" },
      select: { id: true, code: true, name: true, hidesFromScope: true },
    }),
    prisma.roomTemplate.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        items: {
          select: {
            categoryId: true,
            defaultQuantity: true,
            category: { select: { id: true, name: true, trackingMode: true } },
          },
        },
      },
    }),
  ]);

  return (
    <div className="mx-auto max-w-5xl">
      <LocationTreeManager
        locations={locations}
        locationTypes={locationTypes}
        roomTypes={roomTypes}
        statuses={statuses}
        roomTemplates={roomTemplates}
        canManage={canManage}
      />
    </div>
  );
}
