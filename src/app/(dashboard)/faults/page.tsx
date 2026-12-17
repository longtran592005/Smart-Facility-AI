import { getTranslations } from "next-intl/server";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { scopedLocationFilter } from "@/modules/auth/service";
import { listScopedFaultReports } from "@/modules/maintenance/service";
import { FaultsManager } from "@/modules/maintenance/ui/faults-manager";

export const dynamic = "force-dynamic";

export default async function FaultsPage({
  searchParams,
}: {
  searchParams: Promise<{
    locationId?: string;
    status?: string;
    trust?: string;
    fromDate?: string;
    toDate?: string;
    page?: string;
  }>;
}) {
  const sp = await searchParams;
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  const page = Math.max(1, Number(sp.page) || 1);
  const [result, locationFilter] = await Promise.all([
    listScopedFaultReports(user, {
      locationId: sp.locationId || undefined,
      status: (sp.status || undefined) as
        | "NEW"
        | "ACKNOWLEDGED"
        | "FIXED"
        | "REJECTED"
        | undefined,
      trust: (sp.trust || undefined) as
        | "VERIFIED"
        | "UNVERIFIED"
        | "CORROBORATED"
        | "REJECTED"
        | undefined,
      fromDate: sp.fromDate || undefined,
      toDate: sp.toDate || undefined,
      page,
      pageSize: 20,
    }),
    scopedLocationFilter(user),
  ]);

  if (!result.canManage && result.total === 0) {
    // Kiểm tra lại xem có quyền fault.read không
    const { can } = await import("@/modules/auth/service");
    const canRead = await can(user, "fault.read", null);
    if (!canRead) {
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
    <FaultsManager
      reports={result.reports.map((r) => ({
        id: r.id,
        locationId: r.locationId,
        trust: r.trust,
        status: r.status,
        source: r.source,
        description: r.description,
        resolutionNote: r.resolutionNote,
        createdAt: r.createdAt.toISOString(),
        location: r.location,
        issueType: r.issueType,
        reporter: r.reporter,
        items: r.items.map((item) => ({
          id: item.id,
          quantity: item.quantity,
          asset: item.asset
            ? {
                id: item.asset.id,
                assetCode: item.asset.assetCode,
                name: item.asset.name,
                status: item.asset.status,
              }
            : null,
          category: item.category,
        })),
        attachments: r.attachments,
      }))}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      groupSummaries={result.groupSummaries}
      locations={locations}
      canManage={result.canManage}
      initialFilters={{
        locationId: sp.locationId,
        status: sp.status,
        trust: sp.trust,
        fromDate: sp.fromDate,
        toDate: sp.toDate,
      }}
    />
  );
}
