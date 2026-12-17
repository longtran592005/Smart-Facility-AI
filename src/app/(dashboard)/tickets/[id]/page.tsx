import { getTranslations } from "next-intl/server";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { getTicketDetail, TicketServiceError } from "@/modules/tickets/service";
import { TicketDetailClient } from "@/modules/tickets/ui/ticket-detail-client";

export const dynamic = "force-dynamic";

export default async function TicketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireAuthenticatedUser();
  const tCommon = await getTranslations("common");

  let detail: Awaited<ReturnType<typeof getTicketDetail>> | null = null;
  let errorMsg: string | null = null;

  try {
    detail = await getTicketDetail(user, id);
  } catch (err) {
    errorMsg =
      err instanceof TicketServiceError ? err.message : tCommon("noPermission");
  }

  if (!detail) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            {errorMsg ?? tCommon("noPermission")}
          </CardTitle>
        </CardHeader>
      </Card>
    );
  }

  const allAttachments = detail.ticket.faultReports.flatMap(
    (fr) => fr.attachments
  );

  return (
    <TicketDetailClient
      ticket={{
        id: detail.ticket.id,
        code: detail.ticket.code,
        title: detail.ticket.title,
        description: detail.ticket.description,
        priority: detail.ticket.priority,
        status: detail.ticket.status,
        dueAt: detail.ticket.dueAt ? detail.ticket.dueAt.toISOString() : null,
        resolutionNote: detail.ticket.resolutionNote,
        location: detail.ticket.location,
        createdBy: detail.ticket.createdBy,
        assignedTo: detail.ticket.assignedTo,
        acceptedBy: detail.ticket.acceptedBy,
        items: detail.ticket.items,
        events: detail.ticket.events.map((ev) => ({
          id: ev.id,
          type: ev.type,
          content: ev.content,
          createdAt: ev.createdAt.toISOString(),
          actor: ev.actor,
        })),
        costs: detail.ticket.costs.map((c) => ({
          id: c.id,
          kind: c.kind,
          amount: c.amount.toString(),
          description: c.description,
          createdAt: c.createdAt.toISOString(),
          supplier: c.supplier,
          createdBy: c.createdBy,
        })),
        attachments: allAttachments,
      }}
      totalCost={detail.totalCost.toString()}
      technicians={detail.technicians}
      suppliers={detail.suppliers}
      permissions={detail.permissions}
      currentUserId={user.id}
    />
  );
}
