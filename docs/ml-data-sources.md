# Nguồn dữ liệu cho các mô hình ML và Tối ưu hóa (Giai đoạn 5–6)

Tài liệu này mô tả chính xác các bảng và cột trong PostgreSQL cung cấp dữ liệu thực nghiệm cho các thuật toán tự cài bằng TypeScript ở giai đoạn sau.

## 1. Dự đoán nguy cơ hỏng (Logistic Regression / Decision Tree / Random Forest)
- `assets`: `id`, `category_id`, `location_id`, `status`, `attributes` (năm sử dụng, cấu hình, số giờ đèn chiếu nếu có), `created_at`.
- `fault_reports` + `fault_report_items`: `created_at`, `trust`, `issue_type_id`, `asset_id`, `category_id`, `quantity` → tính tần suất hỏng tích lũy, khoảng thời gian giữa các lần hỏng (MTBF) theo từng thiết bị và từng loại tài sản.
- `maintenance_tickets` + `ticket_items`: `created_at`, `started_at`, `completed_at`, `accepted_at`, `priority`, `outcome` (`FIXED`/`DISPOSED`) → tính thời gian sửa trung bình (MTTR), tỉ lệ tái hỏng sau sửa chữa.
- `asset_movements`: `movement_type`, `created_at`, `from_location_id`, `to_location_id` → theo dõi lịch sử chuyển trạng thái và điều chuyển phòng.

## 2. Phát hiện bất thường (Z-score, IQR)
- `fault_reports`: mật độ báo cáo theo `location_id`, `issue_type_id`, `created_at` (cửa sổ ngày/tuần) để phát hiện phòng hoặc dãy máy có số sự cố tăng đột biến.
- `maintenance_costs`: `amount` (`BIGINT` đồng VND), `kind` (`LABOR`/`PARTS`/`OTHER`), `created_at` → phát hiện phiếu hoặc thiết bị có chi phí bất thường so với phân vị cùng loại.

## 3. Tối ưu bảo trì (Knapsack nhiều ràng buộc) & Monte Carlo
- `maintenance_tickets`: danh sách phiếu đang mở (`NEW`, `ASSIGNED`, `WAITING_PARTS`), độ ưu tiên (`priority`), hạn SLA (`due_at`).
- `maintenance_costs`: dữ liệu chi phí lịch sử theo `category_id` và `issue_type_id` để ước lượng phân phối chi phí và thời gian sửa.
- `locations`: `min_available_threshold`, `capacity` → trọng số ưu tiên phòng quan trọng / phòng gần ngưỡng tối thiểu.

## 4. Hạn chế dữ liệu hiện tại
- Chưa có dữ liệu lịch sử hỏng hóc/sửa chữa trước thời điểm hệ thống đi vào vận hành chính thức.
- Các thông số kỹ thuật chi tiết (`attributes` của máy tính, giờ bóng đèn máy chiếu) và sức chứa phòng (`capacity`) ban đầu có thể trống cho đến khi hoàn tất khảo sát thực tế; mô hình ML phải xử lý giá trị thiếu (`null`) mà không tự bịa số.
