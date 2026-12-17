import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { hashPassword } from "better-auth/crypto";
import { runBaseSeed, type SeedBaseStore } from "./seed-base-logic";

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

async function main() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "";
  const adminName = process.env.SEED_ADMIN_NAME ?? "Quản trị viên Hệ thống";

  if (!adminEmail.trim() || !adminPassword.trim()) {
    throw new Error(
      "Lỗi seed: Phải khai báo SEED_ADMIN_EMAIL và SEED_ADMIN_PASSWORD trong .env.local hoặc biến môi trường."
    );
  }

  const { prisma } = await import("../src/lib/db");

  const store: SeedBaseStore = {
    async upsertOrganization(data) {
      return prisma.organization.upsert({
        where: { code: data.code },
        update: { name: data.name },
        create: { code: data.code, name: data.name },
        select: { id: true },
      });
    },
    async upsertPermission(data) {
      return prisma.permission.upsert({
        where: { code: data.code },
        update: { module: data.module, name: data.name, description: data.description },
        create: data,
        select: { id: true, code: true },
      });
    },
    async upsertRole(data) {
      return prisma.role.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: { name: data.name, description: data.description, isSystem: data.isSystem },
        create: data,
        select: { id: true, code: true },
      });
    },
    async upsertRolePermission(data) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: data.roleId, permissionId: data.permissionId },
        },
        update: {},
        create: data,
      });
    },
    async upsertLocationType(data) {
      await prisma.locationType.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: { name: data.name, levelOrder: data.levelOrder, canBeRoot: data.canBeRoot },
        create: data,
      });
    },
    async upsertRoomType(data) {
      return prisma.roomType.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: { name: data.name, defaultCapacity: data.defaultCapacity },
        create: data,
        select: { id: true, code: true },
      });
    },
    async upsertSystemStatus(data) {
      await prisma.systemStatus.upsert({
        where: {
          organizationId_entityType_code: {
            organizationId: data.organizationId,
            entityType: data.entityType,
            code: data.code,
          },
        },
        update: {
          name: data.name,
          color: data.color,
          sortOrder: data.sortOrder,
          isDefault: data.isDefault,
          hidesFromScope: data.hidesFromScope,
          ...(data.blocksAllocation !== undefined
            ? { blocksAllocation: data.blocksAllocation }
            : {}),
        },
        create: data,
      });
    },
    async upsertAssetCategory(data) {
      return prisma.assetCategory.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: {
          name: data.name,
          shortCode: data.shortCode,
          trackingMode: data.trackingMode,
          codePattern: data.codePattern,
          attributeSchema: data.attributeSchema,
          ...(data.isPortable !== undefined ? { isPortable: data.isPortable } : {}),
        },
        create: data,
        select: { id: true, code: true },
      });
    },
    async upsertRoomTemplate(data) {
      return prisma.roomTemplate.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: {
          roomTypeId: data.roomTypeId,
          name: data.name,
          description: data.description,
        },
        create: data,
        select: { id: true, code: true },
      });
    },
    async upsertRoomTemplateItem(data) {
      await prisma.roomTemplateItem.upsert({
        where: {
          templateId_categoryId: { templateId: data.templateId, categoryId: data.categoryId },
        },
        update: {
          defaultQuantity: data.defaultQuantity,
          isEstimated: data.isEstimated,
        },
        create: data,
      });
    },
    async upsertIssueType(data) {
      await prisma.issueType.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: {
          name: data.name,
          sortOrder: data.sortOrder,
        },
        create: data,
      });
    },
    async upsertTicketPriority(data) {
      return prisma.ticketPriority.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: {
          name: data.name,
          color: data.color,
          sortOrder: data.sortOrder,
        },
        create: data,
        select: { id: true, code: true },
      });
    },
    async ensureSlaPolicy(data) {
      await prisma.slaPolicy.upsert({
        where: { priorityId: data.priorityId },
        update: {},
        create: data,
      });
    },
    async upsertPartyType(data) {
      await prisma.partyType.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: { name: data.name, sortOrder: data.sortOrder },
        create: data,
      });
    },
    async upsertAllocationPurpose(data) {
      await prisma.allocationPurpose.upsert({
        where: {
          organizationId_code: { organizationId: data.organizationId, code: data.code },
        },
        update: { name: data.name, sortOrder: data.sortOrder },
        create: data,
      });
    },
    async findUserByEmail(email) {
      return prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
    },
    async createAdminUserWithAccount(data) {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            organizationId: data.organizationId,
            email: data.email,
            name: data.name,
            emailVerified: true,
            isActive: true,
            mustChangePassword: true,
          },
          select: { id: true },
        });

        await tx.account.create({
          data: {
            accountId: user.id,
            providerId: "credential",
            userId: user.id,
            password: data.hashedPassword,
          },
        });

        return user;
      });
    },
    async ensureOrgWideUserScope(data) {
      const existing = await prisma.userScope.findFirst({
        where: {
          organizationId: data.organizationId,
          userId: data.userId,
          roleId: data.roleId,
          locationId: null,
        },
        select: { id: true },
      });

      if (!existing) {
        await prisma.userScope.create({
          data: {
            organizationId: data.organizationId,
            userId: data.userId,
            roleId: data.roleId,
            locationId: null,
          },
        });
      }
    },
    async getAppSetting(organizationId, key) {
      const row = await prisma.appSetting.findUnique({
        where: { organizationId_key: { organizationId, key } },
        select: { value: true },
      });
      return row?.value ?? null;
    },
    async upsertAppSetting(organizationId, key, value) {
      await prisma.appSetting.upsert({
        where: { organizationId_key: { organizationId, key } },
        update: { value: value as object },
        create: { organizationId, key, value: value as object },
      });
    },
    async hasSeedBaseAuditLog(organizationId) {
      const existing = await prisma.auditLog.findFirst({
        where: {
          organizationId,
          action: "SEED_BASE",
          entityType: "SYSTEM",
        },
        select: { id: true },
      });
      return Boolean(existing);
    },
    async createSeedBaseAuditLog(data) {
      await prisma.auditLog.create({
        data: {
          organizationId: data.organizationId,
          actorId: null,
          action: "SEED_BASE",
          entityType: "SYSTEM",
          entityId: data.organizationId,
          afterData: data.summary as object,
          metadata: { source: "seed" },
        },
      });
    },
    async getCounts() {
      const [
        organizations,
        permissions,
        roles,
        rolePermissions,
        locationTypes,
        roomTypes,
        systemStatuses,
        assetCategories,
        users,
        accounts,
        userScopes,
        auditLogs,
      ] = await Promise.all([
        prisma.organization.count(),
        prisma.permission.count(),
        prisma.role.count(),
        prisma.rolePermission.count(),
        prisma.locationType.count(),
        prisma.roomType.count(),
        prisma.systemStatus.count(),
        prisma.assetCategory.count(),
        prisma.user.count(),
        prisma.account.count(),
        prisma.userScope.count(),
        prisma.auditLog.count(),
      ]);

      return {
        organizations,
        permissions,
        roles,
        rolePermissions,
        locationTypes,
        roomTypes,
        systemStatuses,
        assetCategories,
        users,
        accounts,
        userScopes,
        auditLogs,
      };
    },
  };

  try {
    const counts = await runBaseSeed(
      store,
      { adminEmail, adminPassword, adminName },
      hashPassword
    );
    console.log("Seed nền (4A) thành công. Số lượng bản ghi từng bảng:");
    console.table(counts);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed nền thất bại:", err instanceof Error ? err.message : err);
  process.exit(1);
});
