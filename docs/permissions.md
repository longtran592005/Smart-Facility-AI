# Ma trận Vai trò × Quyền (Smart Facility AI)

Danh sách quyền được định nghĩa duy nhất tại [permissions.ts](file:///d:/1_Tran%20Van%20Long/NCKH/Smart%20Facility%20AI/src/lib/permissions.ts). Seed chạy lại chỉ bổ sung quyền mới chưa từng seed, không ghi đè tùy chỉnh của quản trị viên.

| Mã quyền | Mô-đun | ADMIN | FACILITY_MANAGER | TECHNICIAN | LECTURER | STUDENT |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `location.read` | locations | ✓ | ✓ | ✓ | ✓ | ✓ |
| `location.manage` | locations | ✓ | ✓ | — | — | — |
| `asset.read` | assets | ✓ | ✓ | ✓ | ✓ | ✓ |
| `asset.manage` | assets | ✓ | ✓ | ✓ | — | — |
| `asset.move` | assets | ✓ | ✓ | ✓ | — | — |
| `catalog.manage` | catalog | ✓ | ✓ | — | — | — |
| `role.manage` | auth | ✓ | — | — | — | — |
| `user.manage` | auth | ✓ | ✓ | — | — | — |
| `scope.manage` | auth | ✓ | ✓ | — | — | — |
| `audit.read` | audit | ✓ | ✓ | — | — | — |
| `qr.manage` | qr | ✓ | ✓ | — | — | — |
| `fault.report` | maintenance | ✓ | ✓ | — | ✓ | — |
| `fault.read` | maintenance | ✓ | ✓ | ✓ | ✓ | — |
| `fault.manage` | maintenance | ✓ | ✓ | ✓ | — | — |
| `inventory.read` | inventory | ✓ | ✓ | ✓ | — | — |
| `inventory.perform` | inventory | ✓ | ✓ | ✓ | — | — |
| `inventory.manage` | inventory | ✓ | ✓ | — | — | — |
| `notification.read` | notifications | ✓ | ✓ | — | — | — |
| `ticket.read` | tickets | ✓ | ✓ | ✓ | ✓ | — |
| `ticket.create` | tickets | ✓ | ✓ | — | — | — |
| `ticket.assign` | tickets | ✓ | ✓ | — | — | — |
| `ticket.work` | tickets | ✓ | ✓ | ✓ | — | — |
| `ticket.accept` | tickets | ✓ | ✓ | — | — | — |
| `ticket.cost.manage` | tickets | ✓ | ✓ | ✓ | — | — |
| `supplier.manage` | tickets | ✓ | ✓ | — | — | — |
| `allocation.read` | allocations | ✓ | ✓ | ✓ | ✓ | — |
| `allocation.manage` | allocations | ✓ | ✓ | — | — | — |
| `allocation.request` | allocations | ✓ | ✓ | — | ✓ | — |
| `allocation.approve` | allocations | ✓ | ✓ | — | — | — |
| `party.manage` | allocations | ✓ | ✓ | — | — | — |
| `timetable.import` | imports | ✓ | ✓ | — | — | — |
