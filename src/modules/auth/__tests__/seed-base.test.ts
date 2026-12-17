import { describe, expect, it, vi } from "vitest";
import { SYSTEM_PERMISSIONS } from "@/lib/permissions";
import { runBaseSeed, type SeedBaseStore } from "../../../../prisma/seed-base-logic";

function createMemorySeedStore(): {
  store: SeedBaseStore;
  accounts: Map<string, { id: string; password: string }>;
  users: Map<string, { id: string; email: string }>;
  rolePerms: Set<string>;
} {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const orgs = new Map<string, { id: string; code: string; name: string }>();
  const perms = new Map<string, { id: string; code: string }>();
  const roles = new Map<string, { id: string; organizationId: string; code: string }>();
  const rolePerms = new Set<string>();
  const locTypes = new Map<string, { id: string }>();
  const roomTypes = new Map<string, { id: string }>();
  const statuses = new Map<string, { id: string }>();
  const categories = new Map<string, { id: string }>();
  const users = new Map<string, { id: string; email: string }>();
  const accounts = new Map<string, { id: string; password: string }>();
  const userScopes = new Set<string>();
  const auditLogs: Array<{ organizationId: string }> = [];

  const store: SeedBaseStore = {
    async upsertOrganization(data) {
      const existing = orgs.get(data.code);
      if (existing) {
        existing.name = data.name;
        return { id: existing.id };
      }
      const created = { id: nextId("org"), ...data };
      orgs.set(data.code, created);
      return { id: created.id };
    },
    async upsertPermission(data) {
      const existing = perms.get(data.code);
      if (existing) return existing;
      const created = { id: nextId("perm"), code: data.code };
      perms.set(data.code, created);
      return created;
    },
    async upsertRole(data) {
      const key = `${data.organizationId}:${data.code}`;
      const existing = roles.get(key);
      if (existing) return { id: existing.id, code: existing.code };
      const created = { id: nextId("role"), organizationId: data.organizationId, code: data.code };
      roles.set(key, created);
      return { id: created.id, code: created.code };
    },
    async upsertRolePermission(data) {
      rolePerms.add(`${data.roleId}:${data.permissionId}`);
    },
    async upsertLocationType(data) {
      const key = `${data.organizationId}:${data.code}`;
      if (!locTypes.has(key)) locTypes.set(key, { id: nextId("lt") });
    },
    async upsertRoomType(data) {
      const key = `${data.organizationId}:${data.code}`;
      if (!roomTypes.has(key)) roomTypes.set(key, { id: nextId("rt") });
    },
    async upsertSystemStatus(data) {
      const key = `${data.organizationId}:${data.entityType}:${data.code}`;
      if (!statuses.has(key)) statuses.set(key, { id: nextId("st") });
    },
    async upsertAssetCategory(data) {
      const key = `${data.organizationId}:${data.code}`;
      if (!categories.has(key)) categories.set(key, { id: nextId("cat") });
    },
    async findUserByEmail(email) {
      return users.get(email) ?? null;
    },
    async createAdminUserWithAccount(data) {
      const user = { id: nextId("user"), email: data.email };
      users.set(data.email, user);
      accounts.set(user.id, { id: nextId("acc"), password: data.hashedPassword });
      return { id: user.id };
    },
    async ensureOrgWideUserScope(data) {
      userScopes.add(`${data.organizationId}:${data.userId}:${data.roleId}:NULL`);
    },
    async hasSeedBaseAuditLog(organizationId) {
      return auditLogs.some((l) => l.organizationId === organizationId);
    },
    async createSeedBaseAuditLog(data) {
      auditLogs.push({ organizationId: data.organizationId });
    },
    async getCounts() {
      return {
        organizations: orgs.size,
        permissions: perms.size,
        roles: roles.size,
        rolePermissions: rolePerms.size,
        locationTypes: locTypes.size,
        roomTypes: roomTypes.size,
        systemStatuses: statuses.size,
        assetCategories: categories.size,
        users: users.size,
        accounts: accounts.size,
        userScopes: userScopes.size,
        auditLogs: auditLogs.length,
      };
    },
  };

  return { store, accounts, users, rolePerms };
}

describe("Seed nền 4A (runBaseSeed)", () => {
  it("báo lỗi rõ ràng khi thiếu SEED_ADMIN_EMAIL hoặc SEED_ADMIN_PASSWORD", async () => {
    const { store } = createMemorySeedStore();
    await expect(
      runBaseSeed(
        store,
        { adminEmail: "", adminPassword: "Password123!", adminName: "Admin" },
        async (p) => p
      )
    ).rejects.toThrow(/SEED_ADMIN_EMAIL/);

    await expect(
      runBaseSeed(
        store,
        { adminEmail: "admin@tbu.edu.vn", adminPassword: "", adminName: "Admin" },
        async (p) => p
      )
    ).rejects.toThrow(/SEED_ADMIN_PASSWORD/);
  });

  it("idempotent: chạy hai lần giữ nguyên số bản ghi và không đặt lại mật khẩu admin cũ", async () => {
    const { store, accounts, users } = createMemorySeedStore();
    const hashMock = vi.fn(async (pwd: string) => `hashed:${pwd}`);

    const firstCounts = await runBaseSeed(
      store,
      {
        adminEmail: "admin@tbu.edu.vn",
        adminPassword: "InitPassword123!",
        adminName: "Admin",
      },
      hashMock
    );

    expect(firstCounts).toEqual({
      organizations: 1,
      permissions: SYSTEM_PERMISSIONS.length,
      roles: 5,
      rolePermissions: 27,
      locationTypes: 6,
      roomTypes: 8,
      systemStatuses: 9,
      assetCategories: 13,
      users: 1,
      accounts: 1,
      userScopes: 1,
      auditLogs: 1,
    });
    expect(hashMock).toHaveBeenCalledTimes(1);

    // Giả lập admin đã tự đổi mật khẩu thành công
    const adminUser = users.get("admin@tbu.edu.vn")!;
    accounts.get(adminUser.id)!.password = "hashed:UserChangedPass123!";

    // Chạy seed lần 2
    const secondCounts = await runBaseSeed(
      store,
      {
        adminEmail: "admin@tbu.edu.vn",
        adminPassword: "InitPassword123!",
        adminName: "Admin",
      },
      hashMock
    );

    expect(secondCounts).toEqual(firstCounts);
    expect(hashMock).toHaveBeenCalledTimes(1);
    expect(accounts.get(adminUser.id)!.password).toBe("hashed:UserChangedPass123!");
  });
});
