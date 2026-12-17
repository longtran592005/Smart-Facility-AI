import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  getSeatLayoutForRoom,
  MaintenanceServiceError,
} from "@/modules/maintenance/service";
import { SeatLayoutView } from "@/modules/maintenance/ui/seat-layout-view";

export const dynamic = "force-dynamic";

export default async function RoomSeatsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  let data: Awaited<ReturnType<typeof getSeatLayoutForRoom>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getSeatLayoutForRoom(user, id);
  } catch (error) {
    errorMessage =
      error instanceof MaintenanceServiceError
        ? error.message
        : tCommon("noPermission");
  }

  if (!data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            {errorMessage ?? tCommon("noPermission")}
          </CardTitle>
        </CardHeader>
        <CardContent />
      </Card>
    );
  }

  return (
    <SeatLayoutView
      location={data.location}
      initialLayout={
        data.layout
          ? {
              id: data.layout.id,
              rows: data.layout.rows,
              cols: data.layout.cols,
              orientation: data.layout.orientation as
                | "FRONT_TO_BACK"
                | "BACK_TO_FRONT"
                | "LEFT_TO_RIGHT"
                | "RIGHT_TO_LEFT",
              rowLabels: Array.isArray(data.layout.rowLabels)
                ? (data.layout.rowLabels as string[])
                : null,
              isEstimated: data.layout.isEstimated,
              positions: data.layout.positions,
            }
          : null
      }
      assets={data.assets}
      pendingReports={data.pendingReports.map((r) => ({
        id: r.id,
        trust: r.trust,
        status: r.status,
        description: r.description,
        createdAt: r.createdAt.toISOString(),
        issueType: r.issueType,
        items: r.items,
      }))}
      issueTypes={data.issueTypes}
      categories={data.categories}
      unverifiedAssetIds={data.unverifiedAssetIds}
      stats={data.stats}
      permissions={data.permissions}
    />
  );
}
