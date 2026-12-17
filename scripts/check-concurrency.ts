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
  const { reparentLocation } = await import("../src/modules/locations/service");
  const { removeUserScope } = await import("../src/modules/auth/access-service");

  const orgCode = `__CONC_TEST_${Date.now()}`;
  console.log("Tạo tổ chức kiểm tra song song tạm thời trên Neon...");

  const org = await prisma.organization.create({
    data: { code: orgCode, name: "Tổ chức kiểm tra song song" },
  });

  try {
    const [ltRoot, ltChild] = await Promise.all([
      prisma.locationType.create({
        data: { organizationId: org.id, code: "CAMPUS", name: "Cơ sở", levelOrder: 1 },
      }),
      prisma.locationType.create({
        data: { organizationId: org.id, code: "BUILDING", name: "Tòa nhà", levelOrder: 2 },
      }),
    ]);

    await prisma.systemStatus.create({
      data: {
        organizationId: org.id,
        entityType: "LOCATION",
        code: "ACTIVE",
        name: "Hoạt động",
        color: "#16a34a",
        isDefault: true,
      },
    });

    const root = await prisma.location.create({
      data: {
        id: `${orgCode}_root`,
        organizationId: org.id,
        typeId: ltRoot.id,
        path: `/${orgCode}_root/`,
        code: "ROOT",
        name: "Root",
        status: "ACTIVE",
      },
    });

    const nodeA = await prisma.location.create({
      data: {
        id: `${orgCode}_a`,
        organizationId: org.id,
        parentId: root.id,
        typeId: ltChild.id,
        path: `${root.path}${orgCode}_a/`,
        code: "NODE_A",
        name: "Node A",
        status: "ACTIVE",
      },
    });

    const nodeB = await prisma.location.create({
      data: {
        id: `${orgCode}_b`,
        organizationId: org.id,
        parentId: root.id,
        typeId: ltChild.id,
        path: `${root.path}${orgCode}_b/`,
        code: "NODE_B",
        name: "Node B",
        status: "ACTIVE",
      },
    });

    // Tạo 2 admin toàn tổ chức để test cả reparent song song và gỡ quyền admin song song
    const permLoc = await prisma.permission.upsert({
      where: { code: "location.manage" },
      update: {},
      create: { code: "location.manage", module: "locations", name: "Quản lý vị trí" },
    });
    const permScope = await prisma.permission.upsert({
      where: { code: "scope.manage" },
      update: {},
      create: { code: "scope.manage", module: "auth", name: "Quản lý phạm vi" },
    });

    const adminRole = await prisma.role.create({
      data: { organizationId: org.id, code: "ADMIN", name: "Admin", isSystem: true },
    });
    await prisma.rolePermission.createMany({
      data: [
        { organizationId: org.id, roleId: adminRole.id, permissionId: permLoc.id },
        { organizationId: org.id, roleId: adminRole.id, permissionId: permScope.id },
      ],
    });

    const [admin1, admin2] = await Promise.all([
      prisma.user.create({
        data: {
          organizationId: org.id,
          email: `${orgCode}_a1@example.local`,
          name: "Admin 1",
          isActive: true,
        },
      }),
      prisma.user.create({
        data: {
          organizationId: org.id,
          email: `${orgCode}_a2@example.local`,
          name: "Admin 2",
          isActive: true,
        },
      }),
    ]);

    const [scope1, scope2] = await Promise.all([
      prisma.userScope.create({
        data: { organizationId: org.id, userId: admin1.id, roleId: adminRole.id, locationId: null },
      }),
      prisma.userScope.create({
        data: { organizationId: org.id, userId: admin2.id, roleId: adminRole.id, locationId: null },
      }),
    ]);

    const ctx1 = { id: admin1.id, organizationId: org.id, isActive: true };
    const ctx2 = { id: admin2.id, organizationId: org.id, isActive: true };

    // 1. Hai reparent song song cạnh tranh trên cùng nhánh (branch1 -> floor2 và floor2 -> building2)
    const ltFloor = await prisma.locationType.create({
      data: { organizationId: org.id, code: "FLOOR", name: "Tầng", levelOrder: 3 },
    });
    const ltRoom = await prisma.locationType.create({
      data: { organizationId: org.id, code: "ROOM", name: "Phòng", levelOrder: 4 },
    });
    const floor1 = await prisma.location.create({
      data: {
        id: `${orgCode}_f1`,
        organizationId: org.id,
        parentId: nodeA.id,
        typeId: ltFloor.id,
        path: `${nodeA.path}${orgCode}_f1/`,
        code: "F1",
        name: "Tầng 1",
        status: "ACTIVE",
      },
    });
    const floor2 = await prisma.location.create({
      data: {
        id: `${orgCode}_f2`,
        organizationId: org.id,
        parentId: nodeA.id,
        typeId: ltFloor.id,
        path: `${nodeA.path}${orgCode}_f2/`,
        code: "F2",
        name: "Tầng 2",
        status: "ACTIVE",
      },
    });
    const room1 = await prisma.location.create({
      data: {
        id: `${orgCode}_r1`,
        organizationId: org.id,
        parentId: floor1.id,
        typeId: ltRoom.id,
        path: `${floor1.path}${orgCode}_r1/`,
        code: "R1",
        name: "Phòng 1",
        status: "ACTIVE",
      },
    });

    const reparentResults = await Promise.allSettled([
      reparentLocation(ctx1, { locationId: room1.id, newParentId: floor2.id }),
      reparentLocation(ctx2, { locationId: floor2.id, newParentId: nodeB.id }),
    ]);

    console.log(
      "Kết quả reparent song song:",
      reparentResults.map((r) => r.status)
    );
    assert.deepEqual(
      reparentResults.map((r) => r.status),
      ["fulfilled", "fulfilled"]
    );

    const [afterFloor2, afterRoom1] = await Promise.all([
      prisma.location.findUniqueOrThrow({ where: { id: floor2.id } }),
      prisma.location.findUniqueOrThrow({ where: { id: room1.id } }),
    ]);
    assert.ok(
      afterRoom1.path.startsWith(afterFloor2.path),
      `Path không nhất quán: room1=${afterRoom1.path}, floor2=${afterFloor2.path}`
    );
    assert.ok(
      afterFloor2.path.startsWith(nodeB.path),
      `Path floor2 không nằm dưới nodeB: floor2=${afterFloor2.path}`
    );
    console.log("✓ (1) Reparent song song: không vòng lặp, path cây con nhất quán 100%.");

    // 2. Hai admin gỡ quyền lẫn nhau đồng thời
    const removeResults = await Promise.allSettled([
      removeUserScope(ctx1, scope2.id),
      removeUserScope(ctx2, scope1.id),
    ]);
    const removeSuccessCount = removeResults.filter((r) => r.status === "fulfilled").length;
    console.log(
      "Kết quả gỡ quyền admin song song:",
      removeResults.map((r) => r.status)
    );
    assert.equal(
      removeSuccessCount,
      1,
      "Chỉ được phép tối đa 1 thao tác gỡ quyền admin thành công"
    );
    const remainingAdmins = await prisma.userScope.count({
      where: { organizationId: org.id, locationId: null, roleId: adminRole.id },
    });
    assert.equal(remainingAdmins, 1, "Phải luôn còn ít nhất 1 quản trị viên toàn tổ chức");
    console.log("✓ (2) Gỡ quyền admin song song: chỉ 1 thành công, luôn còn 1 admin.");
  } finally {
    // Dọn dẹp toàn bộ dữ liệu kiểm tra tạm
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { organizationId: org.id } }),
      prisma.userScope.deleteMany({ where: { organizationId: org.id } }),
      prisma.rolePermission.deleteMany({ where: { organizationId: org.id } }),
      prisma.location.deleteMany({ where: { organizationId: org.id } }),
      prisma.locationType.deleteMany({ where: { organizationId: org.id } }),
      prisma.systemStatus.deleteMany({ where: { organizationId: org.id } }),
      prisma.role.deleteMany({ where: { organizationId: org.id } }),
      prisma.user.deleteMany({ where: { organizationId: org.id } }),
      prisma.organization.delete({ where: { id: org.id } }),
    ]);
    await prisma.$disconnect();
    console.log("Đã dọn dẹp sạch dữ liệu kiểm tra tạm trên Neon.");
  }
}

main().catch((err) => {
  console.error("Kiểm tra song song thất bại:", err);
  process.exit(1);
});
