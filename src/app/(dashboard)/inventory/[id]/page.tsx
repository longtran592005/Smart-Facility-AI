import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  getInventorySessionDetail,
  InventoryServiceError,
} from "@/modules/inventory/service";
import { InventoryDetailClient } from "@/modules/inventory/ui/inventory-detail-client";

export const dynamic = "force-dynamic";

export default async function InventoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  let detail: Awaited<ReturnType<typeof getInventorySessionDetail>> | null = null;
  let errorMsg: string | null = null;

  try {
    detail = await getInventorySessionDetail(user, id);
  } catch (err) {
    errorMsg =
      err instanceof InventoryServiceError ? err.message : tCommon("noPermission");
  }

  if (!detail) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            {errorMsg ?? tCommon("noPermission")}
          </CardTitle>
        </CardHeader>
        <CardContent />
      </Card>
    );
  }

  return (
    <InventoryDetailClient
      session={{
        id: detail.session.id,
        status: detail.session.status,
        note: detail.session.note,
        location: detail.session.location,
        createdBy: detail.session.createdBy,
      }}
      initialRecords={detail.records.map((r) => ({
        id: r.id,
        locationId: r.locationId,
        assetId: r.assetId,
        categoryId: r.categoryId,
        expectedQty: r.expectedQty,
        expectedBrokenQty: r.expectedBrokenQty,
        expectedStatus: r.expectedStatus,
        countedQty: r.countedQty,
        countedBrokenQty: r.countedBrokenQty,
        result: r.result,
        misplacedLocationId: r.misplacedLocationId,
        note: r.note,
        location: r.location,
        asset: r.asset,
        category: r.category,
      }))}
      groups={detail.groups}
      allRooms={detail.allRoomsInOrg}
      permissions={detail.permissions}
    />
  );
}
