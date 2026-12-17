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
  const { batchCreateRooms } = await import("../src/modules/locations/batch-service");
  const { batchCreateAssets } = await import("../src/modules/assets/batch-service");

  const orgCode = `__BATCH_CONC_${Date.now()}`;
  console.log("Tạo tổ chức kiểm tra sinh hàng loạt song song trên Neon...");

  const org = await prisma.organization.create({
    data: { code: orgCode, name: "Tổ chức kiểm tra sinh hàng loạt" },
  });

  try {
    const [ltFloor, , rtClass, catPc, catFan] = await Promise.all([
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
          code: "PC",
          name: "Máy tính",
          trackingMode: "SERIALIZED",
        },
      }),
      prisma.assetCategory.create({
        data: {
          organizationId: org.id,
          code: "FAN",
          name: "Quạt",
          trackingMode: "BULK",
        },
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
          create: {
            categoryId: catFan.id,
            defaultQuantity: 4,
            isEstimated: true,
          },
        },
      },
    });

    const floor = await prisma.location.create({
      data: {
        id: `${orgCode}_floor`,
        organizationId: org.id,
        typeId: ltFloor.id,
        path: `/${orgCode}_floor/`,
        code: "T3",
        name: "Tầng 3",
        status: "ACTIVE",
      },
    });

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
        name: "Batch Tester",
        isActive: true,
      },
    });
    await prisma.userScope.create({
      data: { organizationId: org.id, userId: user.id, roleId: role.id, locationId: null },
    });

    const ctx = { id: user.id, organizationId: org.id, isActive: true };

    // 1. Hai lô sinh phòng cùng dải song song
    const roomBatchResults = await Promise.allSettled([
      batchCreateRooms(ctx, {
        parentId: floor.id,
        templateId: template.id,
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 8,
        numberPadding: 2,
        skipExisting: false,
        serializedQuantities: {},
      }),
      batchCreateRooms(ctx, {
        parentId: floor.id,
        templateId: template.id,
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 8,
        numberPadding: 2,
        skipExisting: false,
        serializedQuantities: {},
      }),
    ]);

    const roomSuccess = roomBatchResults.filter((r) => r.status === "fulfilled").length;
    console.log(
      "Kết quả sinh phòng song song:",
      roomBatchResults.map((r) => r.status)
    );
    assert.equal(roomSuccess, 1, "Chỉ tối đa 1 lô sinh phòng cùng dải được thành công");
    const roomCount = await prisma.location.count({
      where: { organizationId: org.id, parentId: floor.id },
    });
    assert.equal(roomCount, 8, "Phải có đúng 8 phòng được tạo, không trùng");
    console.log("✓ (1) Sinh phòng song song cùng dải: 1 lô thành công, không bản ghi trùng.");

    // 2. Hai lô sinh dải tài sản định danh cùng dải song song
    const assetBatchResults = await Promise.allSettled([
      batchCreateAssets(ctx, {
        locationId: floor.id,
        categoryId: catPc.id,
        codePrefix: "F209-M",
        startNumber: 1,
        endNumber: 20,
        numberPadding: 1,
        namePrefix: "Máy tính",
        status: "ACTIVE",
        skipExisting: false,
        attributesJson: {},
      }),
      batchCreateAssets(ctx, {
        locationId: floor.id,
        categoryId: catPc.id,
        codePrefix: "F209-M",
        startNumber: 1,
        endNumber: 20,
        numberPadding: 1,
        namePrefix: "Máy tính",
        status: "ACTIVE",
        skipExisting: false,
        attributesJson: {},
      }),
    ]);

    const assetSuccess = assetBatchResults.filter((r) => r.status === "fulfilled").length;
    console.log(
      "Kết quả sinh dải tài sản song song:",
      assetBatchResults.map((r) => r.status)
    );
    assert.equal(assetSuccess, 1, "Chỉ tối đa 1 lô sinh tài sản cùng dải được thành công");
    const assetCount = await prisma.asset.count({ where: { organizationId: org.id } });
    assert.equal(assetCount, 20, "Phải có đúng 20 tài sản được tạo, không trùng");
    console.log("✓ (2) Sinh tài sản song song cùng dải: 1 lô thành công, không bản ghi trùng.");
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
    console.log("Đã dọn sạch dữ liệu kiểm tra tạm trên Neon.");
  }
}

main().catch((err) => {
  console.error("Kiểm tra sinh hàng loạt song song thất bại:", err);
  process.exit(1);
});
