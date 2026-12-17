import { requireAuthenticatedUser } from "@/modules/auth/session";
import { listRoomTemplates } from "@/modules/catalog/service";
import { RoomTemplatesManager } from "@/modules/catalog/ui/room-templates-manager";

export const dynamic = "force-dynamic";

export default async function RoomTemplatesPage() {
  const user = await requireAuthenticatedUser();
  const data = await listRoomTemplates(user);

  return (
    <div className="mx-auto max-w-5xl">
      <RoomTemplatesManager
        templates={data.templates}
        roomTypes={data.roomTypes}
        assetCategories={data.assetCategories}
        canManage={data.canManage}
      />
    </div>
  );
}
