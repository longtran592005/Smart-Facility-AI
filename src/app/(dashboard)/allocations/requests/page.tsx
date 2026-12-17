import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can, scopedLocationFilter } from "@/modules/auth/service";
import { RoomRequestsClient } from "@/modules/allocations/ui/room-requests-client";

export const dynamic = "force-dynamic";

export default async function RoomRequestsPage() {
  const user = await requireAuthenticatedUser();
  const [canApprove, locationFilter] = await Promise.all([
    can(user, "allocation.approve", null),
    scopedLocationFilter(user),
  ]);

  const [requests, rooms] = await Promise.all([
    prisma.roomRequest.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        requester: { select: { id: true, name: true } },
        party: { select: { name: true } },
        purpose: { select: { name: true } },
        preferredLocation: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.location.findMany({
      where: {
        organizationId: user.organizationId,
        AND: [locationFilter],
        locationType: { code: "ROOM" },
      },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);

  return (
    <RoomRequestsClient
      requests={requests.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        decisionReason: r.decisionReason,
        requester: r.requester,
        party: r.party,
        purpose: r.purpose,
        preferredLocation: r.preferredLocation,
      }))}
      rooms={rooms}
      canApprove={canApprove}
      currentUserId={user.id}
    />
  );
}
