export interface PermissionDefinition {
  code: string;
  module: string;
  name: string;
  description: string;
}

/**
 * Danh sách quyền chuẩn của hệ thống — định nghĩa tại một nơi duy nhất.
 * Seed nền và các kiểm tra quyền ở service đều đọc từ danh sách này.
 */
export const SYSTEM_PERMISSIONS: readonly PermissionDefinition[] = [
  {
    code: "location.read",
    module: "locations",
    name: "Xem cây vị trí",
    description: "Xem danh sách và chi tiết vị trí trong phạm vi được cấp",
  },
  {
    code: "location.manage",
    module: "locations",
    name: "Quản lý cây vị trí",
    description: "Thêm, sửa, ẩn/khôi phục và chuyển cha các node vị trí trong phạm vi",
  },
  {
    code: "asset.read",
    module: "assets",
    name: "Xem tài sản",
    description: "Xem danh sách tài sản định danh và số lượng trong phạm vi",
  },
  {
    code: "asset.manage",
    module: "assets",
    name: "Quản lý tài sản",
    description: "Thêm, sửa thông tin tài sản trong phạm vi",
  },
  {
    code: "asset.move",
    module: "assets",
    name: "Điều chuyển tài sản",
    description: "Chuyển tài sản giữa các phòng trong phạm vi",
  },
  {
    code: "catalog.manage",
    module: "catalog",
    name: "Quản lý danh mục cấu hình",
    description: "Quản lý loại vị trí, loại phòng, trạng thái hệ thống và loại tài sản",
  },
  {
    code: "role.manage",
    module: "auth",
    name: "Quản lý vai trò & quyền",
    description: "Xem ma trận quyền, tạo và chỉnh sửa vai trò không phải hệ thống",
  },
  {
    code: "user.manage",
    module: "auth",
    name: "Quản lý người dùng",
    description: "Tạo tài khoản và vô hiệu hóa/kích hoạt người dùng",
  },
  {
    code: "scope.manage",
    module: "auth",
    name: "Phân công phạm vi",
    description: "Gán và gỡ cặp vai trò × phạm vi cho người dùng trong phạm vi mình quản lý",
  },
  {
    code: "audit.read",
    module: "audit",
    name: "Xem nhật ký hệ thống",
    description: "Tra cứu lịch sử thay đổi (audit logs)",
  },
] as const;

export const SYSTEM_ROLE_CODES = {
  ADMIN: "ADMIN",
  FACILITY_MANAGER: "FACILITY_MANAGER",
  TECHNICIAN: "TECHNICIAN",
  LECTURER: "LECTURER",
  STUDENT: "STUDENT",
} as const;

export interface RoleSeedDefinition {
  code: string;
  name: string;
  description: string;
  permissions: readonly string[];
}

export const SYSTEM_ROLES: readonly RoleSeedDefinition[] = [
  {
    code: SYSTEM_ROLE_CODES.ADMIN,
    name: "Quản trị viên",
    description: "Toàn quyền quản trị hệ thống, cấu hình và phân quyền",
    permissions: SYSTEM_PERMISSIONS.map((p) => p.code),
  },
  {
    code: SYSTEM_ROLE_CODES.FACILITY_MANAGER,
    name: "Quản lý cơ sở vật chất",
    description: "Quản lý cây vị trí, danh mục, tài sản và phân công phạm vi được giao",
    permissions: [
      "location.read",
      "location.manage",
      "asset.read",
      "asset.manage",
      "asset.move",
      "catalog.manage",
      "user.manage",
      "scope.manage",
      "audit.read",
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.TECHNICIAN,
    name: "Kỹ thuật viên",
    description: "Theo dõi, cập nhật tình trạng và điều chuyển tài sản trong phạm vi phụ trách",
    permissions: ["location.read", "asset.read", "asset.manage", "asset.move"],
  },
  {
    code: SYSTEM_ROLE_CODES.LECTURER,
    name: "Giảng viên",
    description: "Tra cứu thông tin phòng và thiết bị trong phạm vi",
    permissions: ["location.read", "asset.read"],
  },
  {
    code: SYSTEM_ROLE_CODES.STUDENT,
    name: "Sinh viên",
    description: "Tra cứu thông tin cơ bản các phòng được phép xem",
    permissions: ["location.read", "asset.read"],
  },
] as const;
