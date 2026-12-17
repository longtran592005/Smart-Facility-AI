import { listRolesAndPermissions } from "@/modules/auth/access-service";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { RolesManager } from "@/modules/auth/ui/roles-manager";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const user = await requireAuthenticatedUser();
  const data = await listRolesAndPermissions(user);

  return (
    <div className="mx-auto max-w-5xl">
      <RolesManager roles={data.roles} permissions={data.permissions} canManage={data.canManage} />
    </div>
  );
}
