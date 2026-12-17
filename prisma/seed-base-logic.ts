import { ENTITY_TYPE } from "../src/lib/constants";
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES } from "../src/lib/permissions";

export interface SeedBaseConfig {
  adminEmail: string;
  adminPassword: string;
  adminName: string;
}

export interface SeedBaseCounts {
  organizations: number;
  permissions: number;
  roles: number;
  rolePermissions: number;
  locationTypes: number;
  roomTypes: number;
  systemStatuses: number;
  assetCategories: number;
  users: number;
  accounts: number;
  userScopes: number;
  auditLogs: number;
}

export interface SeedBaseStore {
  upsertOrganization(data: { code: string; name: string }): Promise<{ id: string }>;
  upsertPermission(data: {
    code: string;
    module: string;
    name: string;
    description: string;
  }): Promise<{ id: string; code: string }>;
  upsertRole(data: {
    organizationId: string;
    code: string;
    name: string;
    description: string;
    isSystem: boolean;
  }): Promise<{ id: string; code: string }>;
  upsertRolePermission(data: {
    organizationId: string;
    roleId: string;
    permissionId: string;
  }): Promise<void>;
  upsertLocationType(data: {
    organizationId: string;
    code: string;
    name: string;
    levelOrder: number;
    canBeRoot: boolean;
  }): Promise<void>;
  upsertRoomType(data: {
    organizationId: string;
    code: string;
    name: string;
    defaultCapacity: number | null;
  }): Promise<{ id: string; code: string }>;
  upsertSystemStatus(data: {
    organizationId: string;
    entityType: string;
    code: string;
    name: string;
    color: string;
    sortOrder: number;
    isDefault: boolean;
    hidesFromScope: boolean;
    blocksAllocation?: boolean;
  }): Promise<void>;
  upsertAssetCategory(data: {
    organizationId: string;
    code: string;
    name: string;
    shortCode: string | null;
    trackingMode: "SERIALIZED" | "BULK";
    codePattern: string | null;
    isPortable?: boolean;
    attributeSchema: Array<{
      key: string;
      label: string;
      type: "text" | "number" | "date" | "select";
      required: boolean;
      options?: string[];
    }>;
  }): Promise<{ id: string; code: string }>;
  upsertRoomTemplate(data: {
    organizationId: string;
    roomTypeId: string;
    code: string;
    name: string;
    description: string;
  }): Promise<{ id: string; code: string }>;
  upsertRoomTemplateItem(data: {
    organizationId: string;
    templateId: string;
    categoryId: string;
    defaultQuantity: number;
    isEstimated: boolean;
  }): Promise<void>;
  upsertIssueType(data: {
    organizationId: string;
    code: string;
    name: string;
    sortOrder: number;
  }): Promise<void>;
  upsertTicketPriority(data: {
    organizationId: string;
    code: string;
    name: string;
    color: string;
    sortOrder: number;
  }): Promise<{ id: string; code: string }>;
  ensureSlaPolicy(data: {
    organizationId: string;
    priorityId: string;
    targetHours: number | null;
  }): Promise<void>;
  upsertPartyType(data: {
    organizationId: string;
    code: string;
    name: string;
    sortOrder: number;
  }): Promise<void>;
  upsertAllocationPurpose(data: {
    organizationId: string;
    code: string;
    name: string;
    sortOrder: number;
  }): Promise<void>;
  findUserByEmail(email: string): Promise<{ id: string } | null>;
  createAdminUserWithAccount(data: {
    organizationId: string;
    email: string;
    name: string;
    hashedPassword: string;
  }): Promise<{ id: string }>;
  ensureOrgWideUserScope(data: {
    organizationId: string;
    userId: string;
    roleId: string;
  }): Promise<void>;
  getAppSetting(organizationId: string, key: string): Promise<unknown | null>;
  upsertAppSetting(organizationId: string, key: string, value: unknown): Promise<void>;
  hasSeedBaseAuditLog(organizationId: string): Promise<boolean>;
  createSeedBaseAuditLog(data: {
    organizationId: string;
    summary: Record<string, unknown>;
  }): Promise<void>;
  getCounts(): Promise<SeedBaseCounts>;
}

export const BASE_LOCATION_TYPES = [
  { code: "ORGANIZATION", name: "Tổ chức", levelOrder: 1, canBeRoot: true },
  { code: "CAMPUS", name: "Cơ sở", levelOrder: 2, canBeRoot: true },
  { code: "BUILDING", name: "Tòa nhà", levelOrder: 3, canBeRoot: false },
  { code: "FLOOR", name: "Tầng", levelOrder: 4, canBeRoot: false },
  { code: "ROOM", name: "Phòng", levelOrder: 5, canBeRoot: false },
  { code: "ZONE", name: "Khu vực", levelOrder: 6, canBeRoot: false },
] as const;

export const BASE_ROOM_TYPES = [
  { code: "CLASSROOM", name: "Phòng học", defaultCapacity: null },
  { code: "COMPUTER_LAB", name: "Phòng máy tính", defaultCapacity: null },
  { code: "MEETING_ROOM", name: "Phòng họp", defaultCapacity: null },
  { code: "CONFERENCE_HALL", name: "Phòng hội thảo", defaultCapacity: null },
  { code: "OFFICE", name: "Văn phòng", defaultCapacity: null },
  { code: "LIBRARY", name: "Thư viện", defaultCapacity: null },
  { code: "STORAGE", name: "Kho", defaultCapacity: null },
  { code: "OTHER", name: "Khác", defaultCapacity: null },
] as const;

export const BASE_SYSTEM_STATUSES = [
  {
    entityType: ENTITY_TYPE.LOCATION,
    code: "ACTIVE",
    name: "Hoạt động",
    color: "#16a34a",
    sortOrder: 1,
    isDefault: true,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.LOCATION,
    code: "UNDER_REPAIR",
    name: "Đang sửa",
    color: "#d97706",
    sortOrder: 2,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.LOCATION,
    code: "CLOSED",
    name: "Đóng cửa",
    color: "#64748b",
    sortOrder: 3,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.LOCATION,
    code: "HIDDEN",
    name: "Ẩn",
    color: "#94a3b8",
    sortOrder: 4,
    isDefault: false,
    hidesFromScope: true,
  },
  {
    entityType: ENTITY_TYPE.ASSET,
    code: "ACTIVE",
    name: "Hoạt động",
    color: "#16a34a",
    sortOrder: 1,
    isDefault: true,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.ASSET,
    code: "FAULTY",
    name: "Hỏng",
    color: "#dc2626",
    sortOrder: 2,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.ASSET,
    code: "UNDER_REPAIR",
    name: "Đang sửa",
    color: "#d97706",
    sortOrder: 3,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.ASSET,
    code: "DISPOSED",
    name: "Thanh lý",
    color: "#64748b",
    sortOrder: 4,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.ASSET,
    code: "LOST",
    name: "Thất lạc",
    color: "#7c3aed",
    sortOrder: 5,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "NEW",
    name: "Mới tạo",
    color: "#2563eb",
    sortOrder: 1,
    isDefault: true,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "ASSIGNED",
    name: "Đã phân công",
    color: "#0284c7",
    sortOrder: 2,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "IN_PROGRESS",
    name: "Đang xử lý",
    color: "#d97706",
    sortOrder: 3,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "WAITING_PARTS",
    name: "Chờ linh kiện",
    color: "#7c3aed",
    sortOrder: 4,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "DONE",
    name: "Hoàn tất sửa chữa",
    color: "#059669",
    sortOrder: 5,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "ACCEPTED",
    name: "Đã nghiệm thu",
    color: "#16a34a",
    sortOrder: 6,
    isDefault: false,
    hidesFromScope: false,
  },
  {
    entityType: ENTITY_TYPE.TICKET,
    code: "CANCELLED",
    name: "Đã hủy",
    color: "#64748b",
    sortOrder: 7,
    isDefault: false,
    hidesFromScope: false,
  },
] as const;

export const BASE_PARTY_TYPES = [
  { code: "CLASS", name: "Lớp học", sortOrder: 1 },
  { code: "FACULTY", name: "Khoa / Đơn vị", sortOrder: 2 },
  { code: "LECTURER", name: "Giảng viên", sortOrder: 3 },
  { code: "EXTERNAL", name: "Đơn vị ngoài", sortOrder: 4 },
] as const;

export const BASE_ALLOCATION_PURPOSES = [
  { code: "LECTURE", name: "Học lý thuyết", sortOrder: 1 },
  { code: "PRACTICE", name: "Thực hành", sortOrder: 2 },
  { code: "EXAM", name: "Thi", sortOrder: 3 },
  { code: "MEETING", name: "Họp", sortOrder: 4 },
  { code: "SEMINAR", name: "Hội thảo", sortOrder: 5 },
  { code: "CLUB", name: "Sinh hoạt CLB", sortOrder: 6 },
  { code: "OTHER", name: "Khác", sortOrder: 7 },
] as const;

export const BASE_TICKET_PRIORITIES = [
  { code: "LOW", name: "Thấp", color: "#64748b", sortOrder: 1 },
  { code: "NORMAL", name: "Bình thường", color: "#2563eb", sortOrder: 2 },
  { code: "HIGH", name: "Cao", color: "#d97706", sortOrder: 3 },
  { code: "URGENT", name: "Khẩn cấp", color: "#dc2626", sortOrder: 4 },
] as const;

export const BASE_ASSET_CATEGORIES: Array<{
  code: string;
  name: string;
  shortCode: string | null;
  trackingMode: "SERIALIZED" | "BULK";
  codePattern: string | null;
  attributeSchema: Array<{
    key: string;
    label: string;
    type: "text" | "number" | "date" | "select";
    required: boolean;
  }>;
}> = [
  {
    code: "PC",
    name: "Máy tính",
    shortCode: "M",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [
      { key: "cpu", label: "CPU", type: "text", required: false },
      { key: "ram", label: "RAM", type: "text", required: false },
      { key: "storage", label: "Ổ cứng", type: "text", required: false },
      { key: "os", label: "Hệ điều hành", type: "text", required: false },
    ],
  },
  {
    code: "PROJECTOR",
    name: "Máy chiếu",
    shortCode: "MC",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [
      { key: "brightness_lumens", label: "Độ sáng (ANSI lumens)", type: "number", required: false },
      { key: "lamp_hours", label: "Giờ sử dụng bóng đèn", type: "number", required: false },
    ],
  },
  {
    code: "AIR_CONDITIONER",
    name: "Điều hòa",
    shortCode: "DH",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [
      { key: "capacity_btu", label: "Công suất (BTU)", type: "number", required: false },
    ],
  },
  {
    code: "SPEAKER",
    name: "Loa",
    shortCode: "LOA",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [],
  },
  {
    code: "MICROPHONE",
    name: "Micro",
    shortCode: "MIC",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [],
  },
  {
    code: "AMPLIFIER",
    name: "Amply",
    shortCode: "AMP",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [],
  },
  {
    code: "PRINTER",
    name: "Máy in",
    shortCode: "IN",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [],
  },
  {
    code: "NETWORK_SWITCH",
    name: "Switch mạng",
    shortCode: "SW",
    trackingMode: "SERIALIZED",
    codePattern: "{ROOM}-{SHORT}{N}",
    attributeSchema: [],
  },
  { code: "DESK", name: "Bàn", shortCode: null, trackingMode: "BULK", codePattern: null, attributeSchema: [] },
  { code: "CHAIR", name: "Ghế", shortCode: null, trackingMode: "BULK", codePattern: null, attributeSchema: [] },
  { code: "BOARD", name: "Bảng", shortCode: null, trackingMode: "BULK", codePattern: null, attributeSchema: [] },
  { code: "FAN", name: "Quạt", shortCode: null, trackingMode: "BULK", codePattern: null, attributeSchema: [] },
  { code: "LIGHT", name: "Đèn", shortCode: null, trackingMode: "BULK", codePattern: null, attributeSchema: [] },
];

export const BASE_ROOM_TEMPLATES = [
  {
    code: "STANDARD_CLASSROOM",
    name: "Phòng học chuẩn",
    roomTypeCode: "CLASSROOM",
    description: "Mẫu phòng học lý thuyết chuẩn (giá trị mặc định chờ khảo sát thực tế)",
    items: [
      { categoryCode: "PROJECTOR", defaultQuantity: 1, isEstimated: true },
      { categoryCode: "BOARD", defaultQuantity: 1, isEstimated: true },
      { categoryCode: "AIR_CONDITIONER", defaultQuantity: 1, isEstimated: true },
      { categoryCode: "FAN", defaultQuantity: 4, isEstimated: true },
      { categoryCode: "LIGHT", defaultQuantity: 6, isEstimated: true },
      { categoryCode: "DESK", defaultQuantity: 20, isEstimated: true },
      { categoryCode: "CHAIR", defaultQuantity: 20, isEstimated: true },
    ],
  },
  {
    code: "COMPUTER_LAB",
    name: "Phòng máy",
    roomTypeCode: "COMPUTER_LAB",
    description: "Mẫu phòng máy tính thực hành (số lượng máy cụ thể cấu hình khi sinh)",
    items: [
      { categoryCode: "PC", defaultQuantity: 1, isEstimated: true },
      { categoryCode: "PROJECTOR", defaultQuantity: 1, isEstimated: true },
      { categoryCode: "NETWORK_SWITCH", defaultQuantity: 1, isEstimated: true },
    ],
  },
] as const;

export const BASE_ISSUE_TYPES = [
  { code: "NO_POWER", name: "Không lên nguồn", sortOrder: 1 },
  { code: "DISPLAY", name: "Màn hình", sortOrder: 2 },
  { code: "PERIPHERAL", name: "Bàn phím / Chuột", sortOrder: 3 },
  { code: "NETWORK", name: "Mạng", sortOrder: 4 },
  { code: "SOFTWARE", name: "Phần mềm", sortOrder: 5 },
  { code: "SLOW", name: "Quá chậm", sortOrder: 6 },
  { code: "PHYSICAL_DAMAGE", name: "Vỡ / Hư vật lý", sortOrder: 7 },
  { code: "OTHER", name: "Khác", sortOrder: 8 },
] as const;

export async function runBaseSeed(
  store: SeedBaseStore,
  config: SeedBaseConfig,
  hashPasswordFn: (password: string) => Promise<string>
): Promise<SeedBaseCounts> {
  if (!config.adminEmail.trim() || !config.adminPassword.trim()) {
    throw new Error(
      "Thiếu biến môi trường SEED_ADMIN_EMAIL hoặc SEED_ADMIN_PASSWORD để tạo tài khoản quản trị."
    );
  }

  // 1. Organization
  const org = await store.upsertOrganization({
    code: "tdhtb",
    name: "Trường Đại học Thái Bình",
  });

  // 2. Permissions
  const permIdByCode = new Map<string, string>();
  for (const perm of SYSTEM_PERMISSIONS) {
    const saved = await store.upsertPermission(perm);
    permIdByCode.set(saved.code, saved.id);
  }

  // 3. Roles & RolePermissions (chỉ bổ sung quyền mới chưa từng seed, không ghi đè quyền admin đã gỡ)
  const SEEDED_PERMS_KEY = "seeded_role_permissions";
  const rawHistory = await store.getAppSetting(org.id, SEEDED_PERMS_KEY);
  const seededHistory: Record<string, string[]> =
    rawHistory && typeof rawHistory === "object" && !Array.isArray(rawHistory)
      ? { ...(rawHistory as Record<string, string[]>) }
      : {};

  const roleIdByCode = new Map<string, string>();
  for (const roleDef of SYSTEM_ROLES) {
    const role = await store.upsertRole({
      organizationId: org.id,
      code: roleDef.code,
      name: roleDef.name,
      description: roleDef.description,
      isSystem: true,
    });
    roleIdByCode.set(role.code, role.id);

    const previouslySeeded = new Set(seededHistory[roleDef.code] ?? []);
    const nextSeeded = new Set(previouslySeeded);

    for (const permCode of roleDef.permissions) {
      if (previouslySeeded.has(permCode)) {
        // Quyền này đã từng được seed; nếu admin đã chủ động gỡ thì không gán lại
        continue;
      }
      const permissionId = permIdByCode.get(permCode);
      if (permissionId) {
        await store.upsertRolePermission({
          organizationId: org.id,
          roleId: role.id,
          permissionId,
        });
        nextSeeded.add(permCode);
      }
    }

    seededHistory[roleDef.code] = Array.from(nextSeeded);
  }

  await store.upsertAppSetting(org.id, SEEDED_PERMS_KEY, seededHistory);

  // 7c. IssueTypes mặc định cho báo hỏng
  for (const issueDef of BASE_ISSUE_TYPES) {
    await store.upsertIssueType({
      organizationId: org.id,
      ...issueDef,
    });
  }

  // Cấu hình ngưỡng rate limit mặc định (chỉ tạo nếu chưa có để không ghi đè chỉnh sửa của admin)
  const existingRateLimitSetting = await store.getAppSetting(org.id, "rate_limit_config");
  if (!existingRateLimitSetting) {
    await store.upsertAppSetting(org.id, "rate_limit_config", {
      ipLimit: 20,
      ipWindowSeconds: 600,
      ipHourlyLimit: 60,
      ipHourlyWindowSeconds: 3600,
      deviceLimit: 10,
      deviceWindowSeconds: 600,
      targetLimit: 10,
      targetWindowSeconds: 600,
      globalFaultReportLimit: 300,
      globalFaultReportWindowSeconds: 600,
      qrViewLimit: 60,
      qrViewWindowSeconds: 60,
      retentionDays: 2,
    });
  }

  // Cấu hình xác thực báo hỏng ẩn danh (mục 15 AGENTS.md)
  const existingCorroborate = (await store.getAppSetting(
    org.id,
    "corroborate_config"
  )) as { thresholdDevices?: number; minDistinctIps?: number; windowHours?: number } | null;
  if (!existingCorroborate || typeof existingCorroborate.minDistinctIps !== "number") {
    await store.upsertAppSetting(org.id, "corroborate_config", {
      thresholdDevices: existingCorroborate?.thresholdDevices ?? 3,
      minDistinctIps: existingCorroborate?.minDistinctIps ?? 2,
      windowHours: existingCorroborate?.windowHours ?? 24,
    });
  }

  const existingAnonLimits = await store.getAppSetting(org.id, "anonymous_fault_limits");
  if (!existingAnonLimits) {
    await store.upsertAppSetting(org.id, "anonymous_fault_limits", {
      maxAssets: 10,
      maxBulkItems: 5,
    });
  }

  const existingInventoryConfig = await store.getAppSetting(org.id, "inventory_config");
  if (!existingInventoryConfig) {
    await store.upsertAppSetting(org.id, "inventory_config", {
      maxRecordsPerSession: 2000,
    });
  }

  const existingRetentionConfig = await store.getAppSetting(org.id, "retention_config");
  if (!existingRetentionConfig) {
    await store.upsertAppSetting(org.id, "retention_config", {
      unusedBlobRetentionDays: 1,
      closedAttachmentRetentionDays: 90,
      rejectedAnonAttachmentRetentionDays: 7,
      readNotificationRetentionDays: 60,
    });
  }

  const existingTicketConfig = await store.getAppSetting(org.id, "ticket_config");
  if (!existingTicketConfig) {
    await store.upsertAppSetting(org.id, "ticket_config", {
      allowSelfAccept: false,
    });
  }

  for (const tp of BASE_TICKET_PRIORITIES) {
    const savedPriority = await store.upsertTicketPriority({
      organizationId: org.id,
      ...tp,
    });
    await store.ensureSlaPolicy({
      organizationId: org.id,
      priorityId: savedPriority.id,
      targetHours: null,
    });
  }

  for (const pt of BASE_PARTY_TYPES) {
    await store.upsertPartyType({
      organizationId: org.id,
      ...pt,
    });
  }

  for (const ap of BASE_ALLOCATION_PURPOSES) {
    await store.upsertAllocationPurpose({
      organizationId: org.id,
      ...ap,
    });
  }

  // 4. LocationTypes
  for (const lt of BASE_LOCATION_TYPES) {
    await store.upsertLocationType({
      organizationId: org.id,
      code: lt.code,
      name: lt.name,
      levelOrder: lt.levelOrder,
      canBeRoot: lt.canBeRoot,
    });
  }

  // 5. RoomTypes
  const roomTypeIdByCode = new Map<string, string>();
  for (const rt of BASE_ROOM_TYPES) {
    const savedRt = await store.upsertRoomType({
      organizationId: org.id,
      code: rt.code,
      name: rt.name,
      defaultCapacity: rt.defaultCapacity,
    });
    roomTypeIdByCode.set(savedRt.code, savedRt.id);
  }

  // 6. SystemStatuses
  for (const st of BASE_SYSTEM_STATUSES) {
    await store.upsertSystemStatus({
      organizationId: org.id,
      ...st,
      blocksAllocation:
        st.entityType === ENTITY_TYPE.LOCATION &&
        (st.code === "CLOSED" || st.code === "HIDDEN"),
    });
  }

  // 7. AssetCategories
  const categoryIdByCode = new Map<string, string>();
  for (const cat of BASE_ASSET_CATEGORIES) {
    const savedCat = await store.upsertAssetCategory({
      organizationId: org.id,
      ...cat,
      isPortable: cat.code === "SPEAKER" || cat.code === "MICROPHONE",
    });
    categoryIdByCode.set(savedCat.code, savedCat.id);
  }

  // 7b. RoomTemplates & RoomTemplateItems
  for (const tplDef of BASE_ROOM_TEMPLATES) {
    const roomTypeId = roomTypeIdByCode.get(tplDef.roomTypeCode);
    if (!roomTypeId) continue;
    const savedTpl = await store.upsertRoomTemplate({
      organizationId: org.id,
      roomTypeId,
      code: tplDef.code,
      name: tplDef.name,
      description: tplDef.description,
    });
    for (const item of tplDef.items) {
      const categoryId = categoryIdByCode.get(item.categoryCode);
      if (!categoryId) continue;
      await store.upsertRoomTemplateItem({
        organizationId: org.id,
        templateId: savedTpl.id,
        categoryId,
        defaultQuantity: item.defaultQuantity,
        isEstimated: item.isEstimated,
      });
    }
  }

  // 8. Admin user (chỉ tạo mới nếu chưa tồn tại; không ghi đè mật khẩu cũ khi chạy lại)
  const existingAdmin = await store.findUserByEmail(config.adminEmail.trim());
  const adminUser = existingAdmin
    ? existingAdmin
    : await store.createAdminUserWithAccount({
        organizationId: org.id,
        email: config.adminEmail.trim(),
        name: config.adminName.trim() || "Quản trị viên Hệ thống",
        hashedPassword: await hashPasswordFn(config.adminPassword),
      });

  const adminRoleId = roleIdByCode.get("ADMIN");
  if (!adminRoleId) {
    throw new Error("Không tìm thấy vai trò ADMIN sau khi seed.");
  }

  await store.ensureOrgWideUserScope({
    organizationId: org.id,
    userId: adminUser.id,
    roleId: adminRoleId,
  });

  // 9. Audit log (ghi 1 bản ghi khởi tạo nền để chạy lại giữ nguyên số bản ghi)
  const hasLog = await store.hasSeedBaseAuditLog(org.id);
  if (!hasLog) {
    await store.createSeedBaseAuditLog({
      organizationId: org.id,
      summary: {
        organizationCode: "tdhtb",
        permissions: SYSTEM_PERMISSIONS.length,
        roles: SYSTEM_ROLES.length,
        locationTypes: BASE_LOCATION_TYPES.length,
        roomTypes: BASE_ROOM_TYPES.length,
        systemStatuses: BASE_SYSTEM_STATUSES.length,
        assetCategories: BASE_ASSET_CATEGORIES.length,
      },
    });
  }

  return store.getCounts();
}
