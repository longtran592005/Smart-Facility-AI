import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import {
  resolveFaultGroup,
  submitFaultReport,
} from "../src/modules/maintenance/service";
import type { AuthUserContext } from "../src/modules/auth/service";

async function main() {
  console.log("=== KIỂM TRA STAGE 2B TRÊN NEON THẬT ===");

  const org = await prisma.organization.findFirst({
    where: { code: "tdhtb" },
    select: { id: true },
  });
  if (!org) throw new Error("Chưa chạy seed nền (tdhtb).");

  const f209 = await prisma.location.findFirst({
    where: { organizationId: org.id, code: "F2.09" },
    select: { id: true },
  });
  if (!f209) throw new Error("Chưa chạy seed Tòa F (F2.09).");

  const adminUserRow = await prisma.user.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: {
      id: true,
      organizationId: true,
      email: true,
      name: true,
      isActive: true,
      mustChangePassword: true,
    },
  });
  if (!adminUserRow) throw new Error("Không tìm thấy user active.");
  const adminUser: AuthUserContext = adminUserRow;

  const issueType = await prisma.issueType.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { id: true },
  });
  if (!issueType) throw new Error("Chưa có issueType.");

  const assets = await prisma.asset.findMany({
    where: { organizationId: org.id, locationId: f209.id },
    select: { id: true },
    take: 120,
  });
  console.log(`Số máy tìm thấy ở F2.09: ${assets.length}`);

  // 1. Đo thời gian submitFaultReport cho 120 máy
  const t0 = performance.now();
  const submitRes = await submitFaultReport(
    {
      locationId: f209.id,
      issueTypeId: issueType.id,
      description: "Test 120 máy Stage 2B",
      assetIds: assets.map((a) => a.id),
      bulkItems: [],
      attachments: [],
      source: "WEB",
      honeypot: "",
    },
    { user: adminUser, deviceHash: "check_2b_device" }
  );
  const submitMs = Math.round(performance.now() - t0);
  console.log(
    `1. submitFaultReport (120 máy): ${submitMs} ms | reportId=${submitRes.reportId} | affected=${submitRes.affectedAssetCount}`
  );

  // 2. Đóng nhóm/phiếu -> trả toàn bộ 120 máy về ACTIVE
  const t1 = performance.now();
  await resolveFaultGroup(adminUser, {
    reportIds: [submitRes.reportId],
    action: "FIX",
    resolutionNote: "Test cleanup 2B",
  });
  const fixMs = Math.round(performance.now() - t1);
  const activeCountAfterFix = await prisma.asset.count({
    where: {
      organizationId: org.id,
      locationId: f209.id,
      status: "ACTIVE",
    },
  });
  console.log(
    `2. resolveFaultGroup (FIX 120 máy): ${fixMs} ms | activeCountAfterFix=${activeCountAfterFix}`
  );

  // Dọn dữ liệu test vừa tạo
  await prisma.assetMovement.deleteMany({
    where: {
      organizationId: org.id,
      assetId: { in: assets.map((a) => a.id) },
      movementType: { in: ["FAULT_REPORTED", "FAULT_FIXED"] },
    },
  });
  await prisma.faultReport.delete({ where: { id: submitRes.reportId } });
  await prisma.auditLog.deleteMany({
    where: {
      organizationId: org.id,
      entityId: submitRes.reportId,
    },
  });

  // 3. Kiểm tra unique (layout_id, row_index, col_index) trên seat_positions
  const layout = await prisma.seatLayout.findUnique({
    where: { locationId: f209.id },
    select: { id: true },
  });
  if (layout && assets.length >= 2) {
    let rejectedDuplicateCell = false;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.seatPosition.deleteMany({ where: { layoutId: layout.id } });
        await tx.seatPosition.create({
          data: {
            organizationId: org.id,
            layoutId: layout.id,
            assetId: assets[0].id,
            rowIndex: 1,
            colIndex: 1,
          },
        });
        await tx.seatPosition.create({
          data: {
            organizationId: org.id,
            layoutId: layout.id,
            assetId: assets[1].id,
            rowIndex: 1,
            colIndex: 1,
          },
        });
      });
    } catch {
      rejectedDuplicateCell = true;
    }
    console.log(
      `3. seat_positions chặn 2 máy cùng ô trên DB: ${rejectedDuplicateCell ? "ĐẠT" : "KHÔNG ĐẠT"}`
    );
    if (!rejectedDuplicateCell) {
      throw new Error("seat_positions không chặn 2 máy cùng ô!");
    }
  }

  // 4. Đo dung lượng DB của các bảng 2B
  const sizes = await prisma.$queryRaw<
    Array<{ table_name: string; bytes: bigint; rows: bigint }>
  >`
    SELECT
      relname::text AS table_name,
      pg_total_relation_size(relid) AS bytes,
      n_live_tup AS rows
    FROM pg_stat_user_tables
    WHERE relname IN (
      'issue_types',
      'fault_reports',
      'fault_report_items',
      'fault_attachments',
      'seat_layouts',
      'seat_positions',
      'asset_groups',
      'asset_group_members',
      'rate_limits'
    )
    ORDER BY bytes DESC;
  `;

  const dbSize = await prisma.$queryRaw<Array<{ bytes: bigint }>>`
    SELECT pg_database_size(current_database()) AS bytes;
  `;

  console.log("4. Dung lượng các bảng Stage 2A/2B:");
  let sum2bBytes = 0;
  for (const row of sizes) {
    const b = Number(row.bytes);
    sum2bBytes += b;
    console.log(
      `   - ${row.table_name}: ${(b / 1024).toFixed(1)} KB (${row.rows} rows)`
    );
  }
  console.log(
    `   Tổng bảng 2A/2B: ${(sum2bBytes / 1024).toFixed(1)} KB | Tổng DB hiện tại: ${(
      Number(dbSize[0]?.bytes ?? 0) /
      (1024 * 1024)
    ).toFixed(2)} MB`
  );

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
