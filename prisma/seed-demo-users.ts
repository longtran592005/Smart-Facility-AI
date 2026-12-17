import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { hashPassword } from "better-auth/crypto";

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

async function main() {
  const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "";
  if (!demoPassword.trim()) {
    throw new Error(
      "Thiếu biến môi trường SEED_DEMO_PASSWORD. Vui lòng khai báo trước khi chạy script demo."
    );
  }

  const { prisma } = await import("../src/lib/db");

  try {
    const org = await prisma.organization.findUnique({ where: { code: "tdhtb" } });
    if (!org) {
      throw new Error("Chưa tìm thấy tổ chức 'tdhtb'. Hãy chạy db:seed:base trước.");
    }

    const [roleManager, roleTech, toaF, tang2] = await Promise.all([
      prisma.role.findFirst({ where: { organizationId: org.id, code: "FACILITY_MANAGER" } }),
      prisma.role.findFirst({ where: { organizationId: org.id, code: "TECHNICIAN" } }),
      prisma.location.findFirst({ where: { organizationId: org.id, code: "TOA_F" } }),
      prisma.location.findFirst({ where: { organizationId: org.id, code: "T2" } }),
    ]);

    if (!roleManager || !roleTech || !toaF || !tang2) {
      throw new Error("Thiếu dữ liệu Tòa F hoặc vai trò. Hãy chạy db:seed:base và db:seed:toa-f trước.");
    }

    const hashedPassword = await hashPassword(demoPassword);

    const demoAccounts = [
      {
        email: "demo.manager@tbu.edu.vn",
        name: "[Demo] Quản lý Tòa F",
        roleId: roleManager.id,
        locationId: toaF.id,
      },
      {
        email: "demo.tech@tbu.edu.vn",
        name: "[Demo] Kỹ thuật viên Tầng 2",
        roleId: roleTech.id,
        locationId: tang2.id,
      },
    ];

    for (const acc of demoAccounts) {
      let user = await prisma.user.findUnique({ where: { email: acc.email } });
      if (!user) {
        user = await prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              organizationId: org.id,
              email: acc.email,
              name: acc.name,
              emailVerified: true,
              isActive: true,
              mustChangePassword: false,
            },
          });
          await tx.account.create({
            data: {
              accountId: u.id,
              providerId: "credential",
              userId: u.id,
              password: hashedPassword,
            },
          });
          return u;
        });
      }

      const existingScope = await prisma.userScope.findFirst({
        where: {
          organizationId: org.id,
          userId: user.id,
          roleId: acc.roleId,
          locationId: acc.locationId,
        },
      });
      if (!existingScope) {
        await prisma.userScope.create({
          data: {
            organizationId: org.id,
            userId: user.id,
            roleId: acc.roleId,
            locationId: acc.locationId,
          },
        });
      }
    }

    console.log("Đã tạo/cập nhật 2 tài khoản demo: demo.manager@tbu.edu.vn và demo.tech@tbu.edu.vn.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed tài khoản demo thất bại:", err instanceof Error ? err.message : err);
  process.exit(1);
});
