# Thực nghiệm gợi ý phòng (`suggestRooms`) — Mốc quy tắc cơ bản

## 1. Mục tiêu
Xây dựng bộ gợi ý phòng dạng quy tắc đơn giản chạy hoàn toàn bằng TypeScript trong `src/modules/allocations/service.ts` (`suggestRooms`) để làm mốc so sánh (baseline) cho thuật toán xếp phòng tối ưu B1 ở Giai đoạn 6.

## 2. Quy tắc chấm điểm hiện tại
1. **Lọc cứng (Hard Constraints)**:
   - Phòng thuộc phạm vi `scopedLocationFilter(user)` và có loại `ROOM`.
   - Trạng thái không thuộc `blocks_allocation = true` hoặc `hides_from_scope = true`.
   - Không có lịch `CONFIRMED` giao với khoảng `[startsAt, endsAt]`.
   - Nếu `capacity != null` và `headcount != null`: loại nếu `capacity < headcount`.
   - Đủ số lượng thiết bị `ACTIVE` theo `requiredCategories`.
2. **Chấm điểm mềm (Soft Score, mốc 100)**:
   - Thiếu `capacity`: gắn cảnh báo `"Chưa có sức chứa"`, trừ `15` điểm.
   - Đủ `capacity`: ưu tiên phòng dư sức chứa ít nhất (`-min(40, floor((capacity - headcount) / 2))`).
   - Đúng tầng ưu tiên (`preferredFloorId`): `+20` điểm.
   - Cùng tòa nhà ưu tiên (`preferredBuildingId`): `+10` điểm.
