import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import { runDailyCleanup } from "../src/lib/cron-cleanup";
import {
  applyInventorySession,
  createInventorySession,
  saveInventoryDraft,
  submitInventorySession,
} from "../src/modules/inventory/service";
import { createOrMergeNotification } from "../src/modules/notifications/service";
import type { AuthUserContext } from "../src/modules/auth/service";

async function main() {
  console.log("=== KIỂM TRA STAGE 2C TRÊN NEON THẬT ===");

  const org = await prisma.organization.findFirst({
    where: { code: "tdhtb" },
    select: { id: true },
  });
  if (!org) throw new Error("Chưa có tdhtb.");

  const f209 = await prisma.location.findFirst({
    where: { organizationId: org.id, code: "F2.09" },
    select: { id: true },
  });
  if (!f209) throw new Error("Chưa có F2.09.");

  const adminRow = await prisma.user.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { id: true, organizationId: true, isActive: true },
  });
  if (!adminRow) throw new Error("Không tìm thấy user active.");
  const admin: AuthUserContext = adminRow;

  // Dọn session OPEN/SUBMITTED cũ nếu còn sót ở F2.09
  await prisma.inventorySession.deleteMany({
    where: { organizationId: org.id, locationId: f209.id },
  });

  // 1. Hai đợt OPEN song song cùng phòng -> đúng 1 thành công
  const results = await Promise.allSettled([
    createInventorySession(admin, { locationId: f209.id, note: "Concurrent 1" }),
    createInventorySession(admin, { locationId: f209.id, note: "Concurrent 2" }),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  console.log(
    `1. Hai đợt OPEN song song cùng phòng: fulfilled=${fulfilled.length}, rejected=${rejected.length}`
  );
  if (fulfilled.length !== 1 || rejected.length !== 1) {
    throw new Error("Kiểm tra 2 đợt OPEN song song không đạt!");
  }

  const sessionId = (fulfilled[0] as PromiseFulfilledResult<{ id: string }>).value.id;

  // 2. Snapshot không đổi khi tài sản đổi trạng thái giữa chừng
  const firstRec = await prisma.inventoryRecord.findFirst({
    where: { sessionId, assetId: { not: null } },
    select: { id: true, assetId: true, expectedStatus: true },
  });
  if (firstRec?.assetId) {
    await prisma.asset.update({
      where: { id: firstRec.assetId },
      data: { status: "FAULTY" },
    });
    const recReloaded = await prisma.inventoryRecord.findUnique({
      where: { id: firstRec.id },
      select: { expectedStatus: true },
    });
    console.log(
      `2. Snapshot giữ nguyên sau khi đổi status tài sản: expectedStatus=${recReloaded?.expectedStatus}`
    );
    if (recReloaded?.expectedStatus !== firstRec.expectedStatus) {
      throw new Error("Snapshot bị trôi!");
    }
    await prisma.asset.update({
      where: { id: firstRec.assetId },
      data: { status: firstRec.expectedStatus ?? "ACTIVE" },
    });
  }

  // 3. Đánh dấu tất cả dòng OK rồi Submit + Apply (đo thời gian áp dụng 120 máy)
  const allRecs = await prisma.inventoryRecord.findMany({
    where: { sessionId },
    select: { id: true },
  });
  await saveInventoryDraft(admin, {
    sessionId,
    items: allRecs.map((r) => ({ recordId: r.id, result: "OK" })),
  });
  await submitInventorySession(admin, { sessionId });

  const t0 = performance.now();
  await applyInventorySession(admin, { sessionId });
  const applyMs = Math.round(performance.now() - t0);
  console.log(`3. applyInventorySession (${allRecs.length} máy): ${applyMs} ms`);

  // Dọn dữ liệu kiểm kê test
  await prisma.inventorySession.delete({ where: { id: sessionId } });
  await prisma.auditLog.deleteMany({
    where: { organizationId: org.id, entityId: sessionId },
  });

  // 4. Thông báo gộp đúng khi cùng dedupeKey
  const dedupeKey = `test-dedupe-${Date.now()}`;
  await createOrMergeNotification(prisma, {
    organizationId: org.id,
    userIds: [admin.id],
    type: "FAULT_NEW",
    dedupeKey,
    payload: { locationCode: "F2.09" },
  });
  await createOrMergeNotification(prisma, {
    organizationId: org.id,
    userIds: [admin.id],
    type: "FAULT_NEW",
    dedupeKey,
    payload: { locationCode: "F2.09" },
  });
  const notifRows = await prisma.notification.findMany({
    where: { organizationId: org.id, userId: admin.id, dedupeKey },
  });
  console.log(
    `4. Thông báo gộp theo dedupeKey: rows=${notifRows.length}, count=${notifRows[0]?.count}`
  );
  if (notifRows.length !== 1 || notifRows[0]?.count !== 2) {
    throw new Error("Thông báo gộp không đúng!");
  }
  await prisma.notification.deleteMany({ where: { dedupeKey } });

  // 5. Cron cleanup idempotent
  const c1 = await runDailyCleanup();
  const c2 = await runDailyCleanup();
  console.log("5. Cron cleanup idempotent:", { c1, c2 });

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
