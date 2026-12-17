import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { ImportsClient } from "@/modules/imports/ui/imports-client";

export const dynamic = "force-dynamic";

export default async function ImportsPage() {
  const user = await requireAuthenticatedUser();
  const batches = await prisma.importBatch.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      type: true,
      status: true,
      filename: true,
      createdAt: true,
    },
  });

  return (
    <ImportsClient
      recentBatches={batches.map((b) => ({
        ...b,
        createdAt: b.createdAt.toISOString(),
      }))}
    />
  );
}
