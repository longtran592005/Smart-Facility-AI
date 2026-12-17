import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listCatalogData } from "@/modules/catalog/service";
import { CatalogManager } from "@/modules/catalog/ui/catalog-manager";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const user = await requireAuthenticatedUser();
  const data = await listCatalogData(user);

  return (
    <div className="mx-auto max-w-5xl">
      <CatalogManager
        roomTypes={data.roomTypes}
        locationTypes={data.locationTypes}
        systemStatuses={data.systemStatuses}
        canManage={data.canManage}
      />
    </div>
  );
}
