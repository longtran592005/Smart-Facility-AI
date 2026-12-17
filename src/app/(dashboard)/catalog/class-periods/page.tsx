import { prisma } from "@/lib/db";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { can } from "@/modules/auth/service";
import { ClassPeriodsClient } from "@/modules/allocations/ui/class-periods-client";

export const dynamic = "force-dynamic";

export default async function ClassPeriodsPage() {
  const user = await requireAuthenticatedUser();
  const [canManage, periods] = await Promise.all([
    can(user, "catalog.manage", null),
    prisma.classPeriod.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { periodNumber: "asc" },
    }),
  ]);
  return <ClassPeriodsClient periods={periods} canManage={canManage} />;
}
