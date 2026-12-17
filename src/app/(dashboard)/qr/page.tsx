import { resolveSelectedScopeLocation } from "@/modules/auth/scope-cookie";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listQrPrintableData } from "@/modules/qr/service";
import { QrPrintManager } from "@/modules/qr/ui/qr-print-manager";

export const dynamic = "force-dynamic";

export default async function QrPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;
  const locationId = typeof params.locationId === "string" ? params.locationId : "";

  const selectedScope = await resolveSelectedScopeLocation(user);
  const data = await listQrPrintableData(user, {
    selectedScopePath: selectedScope.selectedLocation?.path ?? null,
    locationId: locationId || undefined,
  });

  return (
    <div className="mx-auto max-w-5xl">
      <QrPrintManager
        canManage={data.canManage}
        locations={data.locations}
        assets={data.assets}
        missingLocCount={data.missingLocCount}
        missingAssetCount={data.missingAssetCount}
        selectedLocationId={locationId}
      />
    </div>
  );
}
