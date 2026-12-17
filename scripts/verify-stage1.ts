import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

async function main() {
  const { prisma } = await import("../src/lib/db");
  try {
    const org = await prisma.organization.findUnique({ where: { code: "tdhtb" } });
    if (!org) throw new Error("Không tìm thấy tổ chức tdhtb");

    const locs = await prisma.location.findMany({
      where: { organizationId: org.id },
      include: {
        locationType: { select: { code: true } },
        roomType: { select: { code: true } },
      },
      orderBy: [{ path: "asc" }],
    });

    const byType: Record<string, number> = {};
    for (const l of locs) {
      byType[l.locationType.code] = (byType[l.locationType.code] ?? 0) + 1;
    }

    const roots = locs.filter((l) => l.parentId === null);
    const nonToaFLocs = locs.filter(
      (l) => l.code !== "CS_CHINH" && !l.path.includes(roots.find((r) => r.code === "CS_CHINH")?.id ?? "___")
    );

    const [pcs, allAssets, stocks] = await Promise.all([
      prisma.asset.count({ where: { organizationId: org.id, category: { code: "PC" } } }),
      prisma.asset.count({ where: { organizationId: org.id } }),
      prisma.assetStock.count({ where: { organizationId: org.id } }),
    ]);

    console.log("Tổng locations:", locs.length);
    console.log("Phân loại location_types:", byType);
    console.log(
      "Các node gốc (parentId = null):",
      roots.map((r) => ({ id: r.id, code: r.code, name: r.name, type: r.locationType.code }))
    );
    console.log(
      "Các node ngoài cây CS_CHINH:",
      nonToaFLocs.map((n) => ({ id: n.id, code: n.code, name: n.name, type: n.locationType.code }))
    );
    console.log("Tài sản PC:", pcs, "| Tổng assets:", allAssets, "| Tổng asset_stocks:", stocks);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
