import { listUsersAndScopes } from "@/modules/auth/access-service";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { UsersManager } from "@/modules/auth/ui/users-manager";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const user = await requireAuthenticatedUser();
  const data = await listUsersAndScopes(user);

  return (
    <div className="mx-auto max-w-5xl">
      <UsersManager
        users={data.users}
        roles={data.roles}
        locations={data.locations}
        canManageUsers={data.canManageUsers}
        canManageScopes={data.canManageScopes}
      />
    </div>
  );
}
