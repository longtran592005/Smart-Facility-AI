import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import assert from "node:assert/strict";

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { checkRateLimit } = await import("../src/lib/rate-limit");

  const testKey = `conc_rl_test_${Date.now()}`;
  const limit = 5;
  const totalRequests = 20;
  const now = Date.now();

  try {
    const results = await Promise.all(
      Array.from({ length: totalRequests }, () =>
        checkRateLimit(testKey, limit, 600, undefined, now)
      )
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const blockedCount = results.filter((r) => !r.allowed).length;

    console.log(`Kết quả 20 request song song (limit=${limit}): allowed=${allowedCount}, blocked=${blockedCount}`);
    assert.equal(allowedCount, limit, `Kỳ vọng đúng ${limit} request qua nhưng nhận ${allowedCount}`);
    assert.equal(blockedCount, totalRequests - limit);

    // Đo kích thước bảng liên quan trên Neon
    const sizeRows = await prisma.$queryRaw<
      Array<{ tbl: string; total_bytes: bigint }>
    >`
      SELECT 'rate_limits' AS tbl, pg_total_relation_size('rate_limits') AS total_bytes
      UNION ALL
      SELECT 'locations' AS tbl, pg_total_relation_size('locations') AS total_bytes
      UNION ALL
      SELECT 'assets' AS tbl, pg_total_relation_size('assets') AS total_bytes
    `;
    console.log(
      "Dung lượng bảng trên Neon:",
      sizeRows.map((r) => ({ table: r.tbl, bytes: Number(r.total_bytes) }))
    );
  } finally {
    await prisma.rateLimit.deleteMany({ where: { key: testKey } });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Kiểm tra rate limit song song thất bại:", err);
  process.exit(1);
});
