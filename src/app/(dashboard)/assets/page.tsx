import { ENTITY_TYPE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { listScopedAssets } from "@/modules/assets/batch-service";
import { AssetsManager } from "@/modules/assets/ui/assets-manager";
import { resolveSelectedScopeLocation } from "@/modules/auth/scope-cookie";
import { getUserScope } from "@/modules/auth/service";
import { requireAuthenticatedUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export default async function AssetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;

  const locationId = typeof params.locationId === "string" ? params.locationId : "";
  const categoryId = typeof params.categoryId === "string" ? params.categoryId : "";
  const status = typeof params.status === "string" ? params.status : "";
  const search = typeof params.search === "string" ? params.search : "";
  const page = typeof params.page === "string" ? Number(params.page) || 1 : 1;

  const [selectedScope, scope] = await Promise.all([
    resolveSelectedScopeLocation(user),
    getUserScope(user),
  ]);

  const canManage = scope.pairs.some((pair) => pair.permissions.includes("asset.manage"));

  const [assetList, categories, statuses] = await Promise.all([
    listScopedAssets(user, {
      selectedScopePath: selectedScope.selectedLocation?.path ?? null,
      locationId: locationId || undefined,
      categoryId: categoryId || undefined,
      status: status || undefined,
      search: search || undefined,
      page,
    }),
    prisma.assetCategory.findMany({
      where: {
        organizationId: user.organizationId,
        trackingMode: "SERIALIZED",
        isActive: true,
      },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, codePattern: true },
    }),
    prisma.systemStatus.findMany({
      where: {
        organizationId: user.organizationId,
        entityType: ENTITY_TYPE.ASSET,
        isActive: true,
      },
      orderBy: { sortOrder: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);

  const locations = selectedScope.selectedLocation
    ? selectedScope.accessibleLocations.filter((l) =>
        l.path.startsWith(selectedScope.selectedLocation!.path)
      )
    : selectedScope.accessibleLocations;

  return (
    <div className="mx-auto max-w-5xl">
      <AssetsManager
        items={assetList.items}
        total={assetList.total}
        page={assetList.page}
        totalPages={assetList.totalPages}
        locations={locations}
        categories={categories}
        statuses={statuses}
        filters={{ locationId, categoryId, status, search }}
        canManage={canManage}
      />
    </div>
  );
}
