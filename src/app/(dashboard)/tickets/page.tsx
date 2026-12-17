import { getTranslations } from "next-intl/server";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can, scopedLocationFilter } from "@/modules/auth/service";
import { listScopedTickets } from "@/modules/tickets/service";
import { TicketsListClient } from "@/modules/tickets/ui/tickets-list-client";

export const dynamic = "force-dynamic";

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    priority?: string;
    locationId?: string;
    mine?: string;
    overdue?: string;
    page?: string;
  }>;
}) {
  const sp = await searchParams;
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  const page = Math.max(1, Number(sp.page) || 1);
  const [data, locationFilter, priorities, canRead, canAssign, canWork, canCreate] =
    await Promise.all([
      listScopedTickets(user, {
        status: sp.status || undefined,
        priority: sp.priority || undefined,
        locationId: sp.locationId || undefined,
        mineOnly: sp.mine === "1",
        overdueOnly: sp.overdue === "1",
        page,
        pageSize: 20,
      }),
      scopedLocationFilter(user),
      prisma.ticketPriority.findMany({
        where: { organizationId: user.organizationId, isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { code: true, name: true },
      }),
      can(user, "ticket.read", null),
      can(user, "ticket.assign", null),
      can(user, "ticket.work", null),
      can(user, "ticket.create", null),
    ]);

  if (!canRead && !canAssign && !canWork && !canCreate) {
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

  const locations = await prisma.location.findMany({
    where: {
      organizationId: user.organizationId,
      AND: [locationFilter],
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });

  return (
    <TicketsListClient
      tickets={data.tickets.map((tk) => ({
        id: tk.id,
        code: tk.code,
        title: tk.title,
        priority: tk.priority,
        status: tk.status,
        dueAt: tk.dueAt ? tk.dueAt.toISOString() : null,
        createdAt: tk.createdAt.toISOString(),
        location: tk.location,
        assignedTo: tk.assignedTo,
        itemCount: tk._count.items,
        totalCost: tk.costs
          .reduce((sum, c) => sum + c.amount, BigInt(0))
          .toString(),
      }))}
      total={data.total}
      page={data.page}
      pageSize={data.pageSize}
      locations={locations}
      priorities={priorities}
      canCreate={data.canCreate}
      initialFilters={{
        status: sp.status,
        priority: sp.priority,
        locationId: sp.locationId,
        mineOnly: sp.mine === "1",
        overdueOnly: sp.overdue === "1",
      }}
    />
  );
}
