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
  {
    code: "qr.manage",
    module: "qr",
    name: "Quản lý mã QR",
    description: "Sinh, thu hồi token QR và in tem nhãn QR",
  },
  {
    code: "fault.report",
    module: "maintenance",
    name: "Báo hỏng thiết bị",
    description: "Gửi báo cáo sự cố/hỏng hóc trong phạm vi được phép",
  },
  {
    code: "fault.read",
    module: "maintenance",
    name: "Xem báo cáo hỏng",
    description: "Xem danh sách và chi tiết báo cáo sự cố trong phạm vi",
  },
  {
    code: "fault.manage",
    module: "maintenance",
    name: "Xử lý báo cáo hỏng",
    description: "Xác nhận, bác bỏ và cập nhật trạng thái xử lý sự cố",
  },
  {
    code: "inventory.read",
    module: "inventory",
    name: "Xem đợt kiểm kê",
    description: "Xem thông tin và kết quả kiểm kê trong phạm vi",
  },
  {
    code: "inventory.perform",
    module: "inventory",
    name: "Thực hiện kiểm kê",
    description: "Ghi nhận số lượng kiểm kê thực tế tại phòng",
  },
  {
    code: "inventory.manage",
    module: "inventory",
    name: "Quản lý & áp dụng kiểm kê",
    description: "Tạo đợt kiểm kê và áp dụng chênh lệch kiểm kê vào hệ thống",
  },
  {
    code: "notification.read",
    module: "notifications",
    name: "Xem thông báo",
    description: "Xem thông báo sự cố và cảnh báo trong ứng dụng",
  },
  {
    code: "ticket.read",
    module: "tickets",
    name: "Xem phiếu sửa chữa",
    description: "Xem danh sách và chi tiết phiếu sửa chữa trong phạm vi",
  },
  {
    code: "ticket.create",
    module: "tickets",
    name: "Tạo phiếu sửa chữa",
    description: "Lập phiếu sửa chữa từ báo cáo hỏng hoặc tạo thủ công",
  },
  {
    code: "ticket.assign",
    module: "tickets",
    name: "Phân công phiếu sửa chữa",
    description: "Giao phiếu sửa chữa cho kỹ thuật viên phụ trách phạm vi",
  },
  {
    code: "ticket.work",
    module: "tickets",
    name: "Thực hiện sửa chữa",
    description: "Cập nhật tiến độ và kết quả xử lý phiếu sửa chữa được giao",
  },
  {
    code: "ticket.accept",
    module: "tickets",
    name: "Nghiệm thu phiếu sửa chữa",
    description: "Nghiệm thu hoàn tất hoặc yêu cầu làm lại phiếu sửa chữa",
  },
  {
    code: "ticket.cost.manage",
    module: "tickets",
    name: "Quản lý chi phí sửa chữa",
    description: "Nhập và chỉnh sửa chi phí nhân công/linh kiện của phiếu",
  },
  {
    code: "supplier.manage",
    module: "tickets",
    name: "Quản lý nhà cung cấp",
    description: "Thêm, sửa và ngừng dùng danh mục nhà cung cấp sửa chữa",
  },
  {
    code: "allocation.read",
    module: "allocations",
    name: "Xem lịch phân phòng",
    description: "Xem lịch sử dụng phòng và thiết bị di động trong phạm vi",
  },
  {
    code: "allocation.manage",
    module: "allocations",
    name: "Quản lý phân phòng",
    description: "Tạo, sửa, hủy lịch phân phòng và cho mượn thiết bị kèm lịch",
  },
  {
    code: "allocation.request",
    module: "allocations",
    name: "Gửi đề nghị mượn phòng",
    description: "Tạo và hủy đề nghị mượn phòng đang chờ duyệt",
  },
  {
    code: "allocation.approve",
    module: "allocations",
    name: "Duyệt đề nghị mượn phòng",
    description: "Phê duyệt, điều phối sang phòng khác hoặc từ chối đề nghị mượn phòng",
  },
  {
    code: "party.manage",
    module: "allocations",
    name: "Quản lý đơn vị sử dụng",
    description: "Quản lý danh mục lớp học, khoa/đơn vị, giảng viên và đối tác ngoài",
  },
  {
    code: "timetable.import",
    module: "imports",
    name: "Import thời khóa biểu & tài sản",
    description: "Nhập dữ liệu thời khóa biểu và sổ kiểm kê từ Excel/CSV",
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
      "qr.manage",
      "fault.report",
      "fault.read",
      "fault.manage",
      "inventory.read",
      "inventory.perform",
      "inventory.manage",
      "notification.read",
      "ticket.read",
      "ticket.create",
      "ticket.assign",
      "ticket.work",
      "ticket.accept",
      "ticket.cost.manage",
      "supplier.manage",
      "allocation.read",
      "allocation.manage",
      "allocation.request",
      "allocation.approve",
      "party.manage",
      "timetable.import",
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.TECHNICIAN,
    name: "Kỹ thuật viên",
    description: "Theo dõi, cập nhật tình trạng và điều chuyển tài sản trong phạm vi phụ trách",
    permissions: [
      "location.read",
      "asset.read",
      "asset.manage",
      "asset.move",
      "fault.read",
      "fault.manage",
      "inventory.read",
      "inventory.perform",
      "ticket.read",
      "ticket.work",
      "ticket.cost.manage",
      "allocation.read",
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.LECTURER,
    name: "Giảng viên",
    description: "Tra cứu thông tin phòng và thiết bị trong phạm vi",
    permissions: [
      "location.read",
      "asset.read",
      "fault.report",
      "fault.read",
      "ticket.read",
      "allocation.read",
      "allocation.request",
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.STUDENT,
    name: "Sinh viên",
    description: "Tra cứu thông tin cơ bản các phòng được phép xem",
    permissions: ["location.read", "asset.read"],
  },
] as const;
