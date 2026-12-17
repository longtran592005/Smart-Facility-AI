import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can } from "@/modules/auth/service";
import { listSlaPolicies, listSuppliers } from "@/modules/tickets/service";
import { SuppliersClient } from "@/modules/tickets/ui/suppliers-client";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  const user = await requireAuthenticatedUser();
  const [{ suppliers, canManage }, slaPolicies, canManageSla] = await Promise.all([
    listSuppliers(user),
    listSlaPolicies(user),
    can(user, "catalog.manage", null),
  ]);

  return (
    <SuppliersClient
      suppliers={suppliers}
      slaPolicies={slaPolicies.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        targetHours: p.slaPolicy?.targetHours ?? null,
      }))}
      canManageSuppliers={canManage}
      canManageSla={canManageSla}
    />
  );
}
