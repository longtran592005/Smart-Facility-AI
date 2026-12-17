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
  const { batchCreateRooms } = await import("../src/modules/locations/batch-service");

  const orgCode = `__BENCH_ROOMS_${Date.now()}`;
  const org = await prisma.organization.create({
    data: { code: orgCode, name: "Tổ chức đo hiệu năng" },
  });

  try {
    const [ltFloor, , rtClass, cProj, cAc, cBoard, cFan, cLight, cDesk, cChair] =
      await Promise.all([
        prisma.locationType.create({
          data: { organizationId: org.id, code: "FLOOR", name: "Tầng", levelOrder: 4 },
        }),
        prisma.locationType.create({
          data: { organizationId: org.id, code: "ROOM", name: "Phòng", levelOrder: 5 },
        }),
        prisma.roomType.create({
          data: { organizationId: org.id, code: "CLASSROOM", name: "Phòng học" },
        }),
        prisma.assetCategory.create({
          data: {
            organizationId: org.id,
            code: "PROJECTOR",
            shortCode: "MC",
            codePattern: "{ROOM}-{SHORT}{N}",
            name: "Máy chiếu",
            trackingMode: "SERIALIZED",
          },
        }),
        prisma.assetCategory.create({
          data: {
            organizationId: org.id,
            code: "AIR_CONDITIONER",
            shortCode: "DH",
            codePattern: "{ROOM}-{SHORT}{N}",
            name: "Điều hòa",
            trackingMode: "SERIALIZED",
          },
        }),
        prisma.assetCategory.create({
          data: { organizationId: org.id, code: "BOARD", name: "Bảng", trackingMode: "BULK" },
        }),
        prisma.assetCategory.create({
          data: { organizationId: org.id, code: "FAN", name: "Quạt", trackingMode: "BULK" },
        }),
        prisma.assetCategory.create({
          data: { organizationId: org.id, code: "LIGHT", name: "Đèn", trackingMode: "BULK" },
        }),
        prisma.assetCategory.create({
          data: { organizationId: org.id, code: "DESK", name: "Bàn", trackingMode: "BULK" },
        }),
        prisma.assetCategory.create({
          data: { organizationId: org.id, code: "CHAIR", name: "Ghế", trackingMode: "BULK" },
        }),
      ]);

    await prisma.systemStatus.createMany({
      data: [
        {
          organizationId: org.id,
          entityType: "LOCATION",
          code: "ACTIVE",
          name: "Hoạt động",
          color: "#16a34a",
          isDefault: true,
        },
        {
          organizationId: org.id,
          entityType: "ASSET",
          code: "ACTIVE",
          name: "Hoạt động",
          color: "#16a34a",
          isDefault: true,
        },
      ],
    });

    const template = await prisma.roomTemplate.create({
      data: {
        organizationId: org.id,
        roomTypeId: rtClass.id,
        code: "STD_CLASS",
        name: "Phòng học chuẩn",
        items: {
          create: [
            { categoryId: cProj.id, defaultQuantity: 1, isEstimated: true },
            { categoryId: cAc.id, defaultQuantity: 1, isEstimated: true },
            { categoryId: cBoard.id, defaultQuantity: 1, isEstimated: true },
            { categoryId: cFan.id, defaultQuantity: 4, isEstimated: true },
            { categoryId: cLight.id, defaultQuantity: 6, isEstimated: true },
            { categoryId: cDesk.id, defaultQuantity: 20, isEstimated: true },
            { categoryId: cChair.id, defaultQuantity: 20, isEstimated: true },
          ],
        },
      },
    });

    const [floor16, floor200] = await Promise.all([
      prisma.location.create({
        data: {
          id: `${orgCode}_f16`,
          organizationId: org.id,
          typeId: ltFloor.id,
          path: `/${orgCode}_f16/`,
          code: "T_16",
          name: "Tầng test 16",
          status: "ACTIVE",
        },
      }),
      prisma.location.create({
        data: {
          id: `${orgCode}_f200`,
          organizationId: org.id,
          typeId: ltFloor.id,
          path: `/${orgCode}_f200/`,
          code: "T_200",
          name: "Tầng test 200",
          status: "ACTIVE",
        },
      }),
    ]);

    const [permLoc, permAsset] = await Promise.all([
      prisma.permission.upsert({
        where: { code: "location.manage" },
        update: {},
        create: { code: "location.manage", module: "locations", name: "Quản lý vị trí" },
      }),
      prisma.permission.upsert({
        where: { code: "asset.manage" },
        update: {},
        create: { code: "asset.manage", module: "assets", name: "Quản lý tài sản" },
      }),
    ]);

    const role = await prisma.role.create({
      data: { organizationId: org.id, code: "ADMIN", name: "Admin", isSystem: true },
    });
    await prisma.rolePermission.createMany({
      data: [
        { organizationId: org.id, roleId: role.id, permissionId: permLoc.id },
        { organizationId: org.id, roleId: role.id, permissionId: permAsset.id },
      ],
    });
    const user = await prisma.user.create({
      data: {
        organizationId: org.id,
        email: `${orgCode}@example.local`,
        name: "Bench User",
        isActive: true,
      },
    });
    await prisma.userScope.create({
      data: { organizationId: org.id, userId: user.id, roleId: role.id, locationId: null },
    });

    const ctx = { id: user.id, organizationId: org.id, isActive: true };

    // Đo 16 phòng
    const t0 = performance.now();
    await batchCreateRooms(ctx, {
      parentId: floor16.id,
      templateId: template.id,
      codePrefix: "F3.",
      startNumber: 1,
      endNumber: 16,
      numberPadding: 2,
      skipExisting: false,
      serializedQuantities: {},
    });
    const ms16 = Math.round(performance.now() - t0);

    // Đo 200 phòng
    const t1 = performance.now();
    await batchCreateRooms(ctx, {
      parentId: floor200.id,
      templateId: template.id,
      codePrefix: "B",
      startNumber: 1,
      endNumber: 200,
      numberPadding: 3,
      skipExisting: false,
      serializedQuantities: {},
    });
    const ms200 = Math.round(performance.now() - t1);

    console.log(`BENCHMARK_RESULT: 16 rooms = ${ms16} ms; 200 rooms = ${ms200} ms (timeout 45000 ms)`);
  } finally {
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { organizationId: org.id } }),
      prisma.assetMovement.deleteMany({ where: { organizationId: org.id } }),
      prisma.assetStock.deleteMany({ where: { organizationId: org.id } }),
      prisma.asset.deleteMany({ where: { organizationId: org.id } }),
      prisma.userScope.deleteMany({ where: { organizationId: org.id } }),
      prisma.rolePermission.deleteMany({ where: { organizationId: org.id } }),
      prisma.roomTemplateItem.deleteMany({ where: { organizationId: org.id } }),
      prisma.roomTemplate.deleteMany({ where: { organizationId: org.id } }),
      prisma.location.deleteMany({ where: { organizationId: org.id } }),
      prisma.locationType.deleteMany({ where: { organizationId: org.id } }),
      prisma.roomType.deleteMany({ where: { organizationId: org.id } }),
      prisma.assetCategory.deleteMany({ where: { organizationId: org.id } }),
      prisma.systemStatus.deleteMany({ where: { organizationId: org.id } }),
      prisma.role.deleteMany({ where: { organizationId: org.id } }),
      prisma.user.deleteMany({ where: { organizationId: org.id } }),
      prisma.organization.delete({ where: { id: org.id } }),
    ]);
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Benchmark thất bại:", err);
  process.exit(1);
});
