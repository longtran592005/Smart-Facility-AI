# Ma trận Vai trò × Quyền mặc định

Nguồn dữ liệu chuẩn trong mã nguồn: [`src/lib/permissions.ts`](../src/lib/permissions.ts).

| Mã quyền | Module | Quản trị viên (`ADMIN`) | Quản lý CSVC (`FACILITY_MANAGER`) | Kỹ thuật viên (`TECHNICIAN`) | Giảng viên (`LECTURER`) | Sinh viên (`STUDENT`) |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `location.read` | `locations` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `location.manage` | `locations` | ✓ | ✓ | — | — | — |
| `asset.read` | `assets` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `asset.manage` | `assets` | ✓ | ✓ | ✓ | — | — |
| `asset.move` | `assets` | ✓ | ✓ | ✓ | — | — |
| `catalog.manage` | `catalog` | ✓ | ✓ | — | — | — |
| `role.manage` | `auth` | ✓ | — | — | — | — |
| `user.manage` | `auth` | ✓ | ✓ | — | — | — |
| `scope.manage` | `auth` | ✓ | ✓ | — | — | — |
| `audit.read` | `audit` | ✓ | ✓ | — | — | — |
| `qr.manage` | `qr` | ✓ | ✓ | — | — | — |
| `fault.report` | `maintenance` | ✓ | ✓ | — | ✓ | — |
| `fault.read` | `maintenance` | ✓ | ✓ | ✓ | ✓ | — |
| `fault.manage` | `maintenance` | ✓ | ✓ | ✓ | — | — |
| `inventory.read` | `inventory` | ✓ | ✓ | ✓ | — | — |
| `inventory.perform` | `inventory` | ✓ | ✓ | ✓ | — | — |
| `inventory.manage` | `inventory` | ✓ | ✓ | — | — | — |
| `notification.read` | `notifications` | ✓ | ✓ | — | — | — |

## Nguyên tắc áp dụng
- Mọi vai trò mặc định đều có `is_system = true`, không cho phép xóa cứng.
- Quyền chỉ có hiệu lực trên nhánh vị trí được gán trong `user_scopes` (hoặc toàn tổ chức khi `location_id IS NULL`), không gộp chéo giữa các cặp vai trò × phạm vi.
- Người gán quyền (`scope.manage`) chỉ được gán trong phạm vi mình quản lý và không được gán vai trò có quyền vượt quá tập quyền của chính mình.
- Khi bổ sung quyền mới ở các giai đoạn sau, `seed-base` chỉ bổ sung quyền mới chưa từng seed, không ghi đè quyền quản trị viên đã chủ động gỡ.
