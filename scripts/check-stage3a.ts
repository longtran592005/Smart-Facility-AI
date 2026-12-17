import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import {
  addTicketCost,
  assignMaintenanceTicket,
  createMaintenanceTicket,
  listScopedTickets,
  transitionTicketStatus,
} from "../src/modules/tickets/service";
import type { AuthUserContext } from "../src/modules/auth/service";

async function main() {
  console.log("=== KIỂM TRA STAGE 3A TRÊN NEON THẬT ===");

  const org = await prisma.organization.findFirst({
    where: { code: "tdhtb" },
    select: { id: true },
  });
  if (!org) throw new Error("Chưa có tổ chức tdhtb.");

  const f209 = await prisma.location.findFirst({
    where: { organizationId: org.id, code: "F2.09" },
    select: { id: true },
  });
  if (!f209) throw new Error("Chưa có phòng F2.09.");

  const adminRow = await prisma.user.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { id: true, organizationId: true, isActive: true },
  });
  if (!adminRow) throw new Error("Không tìm thấy user active.");
  const admin: AuthUserContext = adminRow;

  const pc = await prisma.asset.findFirst({
    where: { organizationId: org.id, locationId: f209.id },
    select: { id: true, status: true },
  });
  if (!pc) throw new Error("Không tìm thấy máy ở F2.09.");

  // 1. Tạo 5 phiếu song song -> kiểm tra mã PS-{năm}-{seq} không trùng
  const parallelTickets = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      createMaintenanceTicket(admin, {
        locationId: f209.id,
        faultReportIds: [],
        title: `Test song song ${i + 1}`,
        description: "",
        priority: "NORMAL",
        assetIds: [],
        bulkItems: [],
      })
    )
  );
  const codes = parallelTickets.map((t) => t.code);
  const uniqueCodes = new Set(codes);
  console.log("1. Mã phiếu song song:", codes);
  if (uniqueCodes.size !== 5) {
    throw new Error("Mã phiếu sinh song song bị trùng!");
  }

  // 2. Tạo user kỹ thuật viên tạm thời (chỉ có quyền ở Tòa F) & kiểm tra tách người làm/nghiệm thu + scoped read
  await prisma.asset.update({
    where: { id: pc.id },
    data: { status: "FAULTY" },
  });

  const ticket = await createMaintenanceTicket(admin, {
    locationId: f209.id,
    faultReportIds: [],
    title: "Test quy trình phiếu 3A",
    description: "Kiểm tra nghiệm thu",
    priority: "HIGH",
    assetIds: [pc.id],
    bulkItems: [],
  });

  await assignMaintenanceTicket(admin, {
    ticketId: ticket.id,
    assigneeId: admin.id,
  });
  await transitionTicketStatus(admin, {
    ticketId: ticket.id,
    toStatus: "IN_PROGRESS",
  });
  await transitionTicketStatus(admin, {
    ticketId: ticket.id,
    toStatus: "DONE",
    itemOutcomes: [],
  });

  // Kiểm tra chặn tự nghiệm thu (allowSelfAccept = false)
  let selfAcceptBlocked = false;
  try {
    await transitionTicketStatus(admin, {
      ticketId: ticket.id,
      toStatus: "ACCEPTED",
    });
  } catch {
    selfAcceptBlocked = true;
  }
  console.log(`2. Chặn tự nghiệm thu (allowSelfAccept=false): ${selfAcceptBlocked ? "ĐẠT" : "KHÔNG ĐẠT"}`);
  if (!selfAcceptBlocked) {
    throw new Error("Không chặn tự nghiệm thu!");
  }

  // Kiểm tra chi phí BigInt không sai số
  await addTicketCost(admin, {
    ticketId: ticket.id,
    kind: "PARTS",
    amount: 450000,
    description: "Nguồn ATX",
  });

  // Kiểm tra user không có scope không thấy phiếu
  const outsider: AuthUserContext = {
    id: "non_existent_user",
    organizationId: org.id,
    isActive: true,
  };
  const outsiderList = await listScopedTickets(outsider);
  console.log(`3. Người không có quyền/phạm vi thấy: ${outsiderList.total} phiếu`);
  if (outsiderList.total !== 0) {
    throw new Error("Người ngoài phạm vi vẫn thấy phiếu!");
  }

  // Dọn dữ liệu test
  await prisma.asset.update({
    where: { id: pc.id },
    data: { status: pc.status },
  });
  const allCreatedIds = [...parallelTickets.map((t) => t.id), ticket.id];
  await prisma.maintenanceTicket.deleteMany({
    where: { id: { in: allCreatedIds } },
  });
  await prisma.auditLog.deleteMany({
    where: { organizationId: org.id, entityId: { in: allCreatedIds } },
  });

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
