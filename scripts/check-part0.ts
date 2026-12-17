import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import {
  incrementStockBrokenQuantity,
  submitFaultReport,
} from "../src/modules/maintenance/service";

async function main() {
  console.log("=== KIỂM TRA PHẦN 0 TRÊN NEON THẬT ===");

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

  const issueType = await prisma.issueType.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { id: true },
  });
  if (!issueType) throw new Error("Chưa có issueType.");

  const testAsset = await prisma.asset.findFirst({
    where: { organizationId: org.id, locationId: f209.id, status: "ACTIVE" },
    select: { id: true, assetCode: true },
  });
  if (!testAsset) throw new Error("Không tìm thấy máy ACTIVE ở F2.09.");

  // 0.2: 3 báo cáo ẩn danh đồng thời từ 3 thiết bị và 3 IP khác nhau
  const concurrentResults = await Promise.all([
    submitFaultReport(
      {
        locationId: f209.id,
        issueTypeId: issueType.id,
        description: "Concurrent 1",
        assetIds: [testAsset.id],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "conc_dev_1", ipHash: "conc_ip_1" }
    ),
    submitFaultReport(
      {
        locationId: f209.id,
        issueTypeId: issueType.id,
        description: "Concurrent 2",
        assetIds: [testAsset.id],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "conc_dev_2", ipHash: "conc_ip_2" }
    ),
    submitFaultReport(
      {
        locationId: f209.id,
        issueTypeId: issueType.id,
        description: "Concurrent 3",
        assetIds: [testAsset.id],
        bulkItems: [],
        attachmentIds: [],
        source: "QR",
        honeypot: "",
      },
      { user: null, deviceHash: "conc_dev_3", ipHash: "conc_ip_3" }
    ),
  ]);

  const reportIds = concurrentResults.map((r) => r.reportId);
  const reportsInDb = await prisma.faultReport.findMany({
    where: { id: { in: reportIds } },
    select: { id: true, trust: true },
  });
  const assetAfter = await prisma.asset.findUnique({
    where: { id: testAsset.id },
    select: { status: true },
  });

  const allCorroborated =
    reportsInDb.length === 3 &&
    reportsInDb.every((r) => r.trust === "CORROBORATED");
  console.log(
    `0.2 Corroborate song song 3 thiết bị/3 IP: assetStatus=${assetAfter?.status} | allCorroborated=${allCorroborated}`
  );
  if (assetAfter?.status !== "FAULTY" || !allCorroborated) {
    throw new Error("0.2 Corroborate song song không đạt!");
  }

  // Dọn dữ liệu test 0.2
  await prisma.asset.update({
    where: { id: testAsset.id },
    data: { status: "ACTIVE" },
  });
  await prisma.faultReport.deleteMany({ where: { id: { in: reportIds } } });
  await prisma.auditLog.deleteMany({
    where: { organizationId: org.id, entityId: { in: reportIds } },
  });

  // 0.3: Test BULK atomic UPDATE không phình số trên Neon
  const chairCat = await prisma.assetCategory.findFirst({
    where: { organizationId: org.id, trackingMode: "BULK" },
    select: { id: true },
  });
  if (chairCat) {
    const tempStock = await prisma.assetStock.upsert({
      where: {
        organizationId_locationId_categoryId: {
          organizationId: org.id,
          locationId: f209.id,
          categoryId: chairCat.id,
        },
      },
      create: {
        organizationId: org.id,
        locationId: f209.id,
        categoryId: chairCat.id,
        quantity: 20,
        brokenQuantity: 0,
      },
      update: {},
      select: { id: true, brokenQuantity: true, quantity: true },
    });

    const prevBroken = tempStock.brokenQuantity;
    await Promise.all([
      prisma.$transaction((tx) =>
        incrementStockBrokenQuantity(tx, {
          stockId: tempStock.id,
          observedBrokenCount: 4,
        })
      ),
      prisma.$transaction((tx) =>
        incrementStockBrokenQuantity(tx, {
          stockId: tempStock.id,
          observedBrokenCount: 6,
        })
      ),
    ]);
    const afterStock = await prisma.assetStock.findUnique({
      where: { id: tempStock.id },
      select: { brokenQuantity: true },
    });
    const overLimitRows = await prisma.$transaction((tx) =>
      incrementStockBrokenQuantity(tx, {
        stockId: tempStock.id,
        observedBrokenCount: tempStock.quantity + 5,
      })
    );
    console.log(
      `0.3 BULK atomic song song: broken=${afterStock?.brokenQuantity} (expected >=6, no inflation) | overLimitRows=${overLimitRows}`
    );
    if (afterStock?.brokenQuantity !== Math.max(prevBroken, 6) || overLimitRows !== 0) {
      throw new Error("0.3 BULK atomic test không đạt!");
    }
    await prisma.assetStock.update({
      where: { id: tempStock.id },
      data: { brokenQuantity: prevBroken },
    });
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
