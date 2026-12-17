import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listAssetCategories } from "@/modules/assets/service";
import { AssetCategoryManager } from "@/modules/assets/ui/asset-category-manager";

export const dynamic = "force-dynamic";

export default async function AssetCategoriesPage() {
  const user = await requireAuthenticatedUser();
  const { categories, canManage } = await listAssetCategories(user);

  return (
    <div className="mx-auto max-w-5xl">
      <AssetCategoryManager categories={categories} canManage={canManage} />
    </div>
  );
}
