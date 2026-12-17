import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import {
  applyImportBatch,
  createImportPreview,
  exportScopedCsv,
} from "../src/modules/imports/service";
import type { AuthUserContext } from "../src/modules/auth/service";

async function main() {
  console.log("=== KIỂM TRA STAGE 3C TRÊN NEON THẬT ===");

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

  // 1. Sinh CSV 1000 dòng tài sản và đo thời gian preview + apply
  const lines = ["assetCode,name,category,room,status,serial"];
  for (let i = 1; i <= 1000; i += 1) {
    lines.push(
      `IMP3C-${i},Thiết bị Import ${i},PC,F2.09,ACTIVE,SN-${i}`
    );
  }
  const csvBuffer = Buffer.from("\uFEFF" + lines.join("\r\n"), "utf8");

  const t0 = performance.now();
  const preview = await createImportPreview({
    user: admin,
    type: "ASSETS",
    filename: "test-1000.csv",
    buffer: csvBuffer,
  });
  const previewMs = Math.round(performance.now() - t0);

  const t1 = performance.now();
  const applied1 = await applyImportBatch(admin, {
    batchId: preview.batchId,
    skipConflicts: false,
    duplicateAssetPolicy: "SKIP",
    overwriteAttributes: false,
    resolutions: {},
  });
  const applyMs = Math.round(performance.now() - t1);

  // Áp dụng lại cùng batch -> phải idempotent
  const applied2 = await applyImportBatch(admin, {
    batchId: preview.batchId,
    skipConflicts: false,
    duplicateAssetPolicy: "SKIP",
    overwriteAttributes: false,
    resolutions: {},
  });

  console.log(
    `1. Import 1000 dòng: preview=${previewMs} ms, apply=${applyMs} ms, appliedCount=${applied1.appliedCount}, idempotentAlreadyApplied=${applied2.alreadyApplied}`
  );
  if (applied1.appliedCount !== 1000 || !applied2.alreadyApplied) {
    throw new Error("Import 1000 dòng hoặc idempotency không đạt!");
  }

  // 2. Xuất CSV kiểm tra BOM UTF-8
  const exported = await exportScopedCsv(admin, "ASSETS");
  console.log(
    `2. Export CSV BOM UTF-8: startsWithBOM=${exported.csv.startsWith("\uFEFF")}`
  );

  // 3. Đo dung lượng DB tổng sau toàn bộ Giai đoạn 3
  const dbSize = await prisma.$queryRaw<Array<{ bytes: bigint }>>`
    SELECT pg_database_size(current_database()) AS bytes;
  `;
  console.log(
    `3. Tổng dung lượng DB hiện tại: ${(
      Number(dbSize[0]?.bytes ?? 0) /
      (1024 * 1024)
    ).toFixed(2)} MB`
  );

  // Dọn 1000 tài sản test & batch
  await prisma.asset.deleteMany({
    where: {
      organizationId: org.id,
      assetCode: { startsWith: "IMP3C-" },
    },
  });
  await prisma.importBatch.delete({ where: { id: preview.batchId } });
  await prisma.auditLog.deleteMany({
    where: { organizationId: org.id, entityId: preview.batchId },
  });

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
