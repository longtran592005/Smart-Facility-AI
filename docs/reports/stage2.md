# Báo cáo Giai đoạn 2 — QR, Báo hỏng, Sơ đồ phòng máy, Kiểm kê, Thông báo & Cron

## 1. Phạm vi đã hoàn thành
- **Phần 2A (QR & Trang công khai & Rate Limit)**:
  - Token công khai `public_token` (16 ký tự base62 sinh bằng `crypto.randomBytes`) cho `locations` và `assets`, hỗ trợ sinh bù theo lô và thu hồi/cấp lại có audit log.
  - Rate limit nguyên tử trong PostgreSQL (`rate_limits`, `INSERT ... ON CONFLICT DO UPDATE ... WHERE count < cap`), khóa IP băm có muối (`RATE_LIMIT_SALT`), khóa dự phòng `ip:no-trusted-ip` kèm bộ đếm thực nghiệm `metric:no-trusted-ip`.
  - Trang công khai `/q/[token]`, màn hình quét `/scan`, trang in tem A4 `/qr` (sinh PDF tại trình duyệt).
- **Phần 2B + Phần 0 (Báo hỏng & Sơ đồ phòng máy)**:
  - Báo hỏng xác thực (`VERIFIED`) và ẩn danh (`UNVERIFIED`), chống trùng một phần trong 24h, đồng thuận tự động (`CORROBORATED`) khi đủ `>= 3` thiết bị và `>= 2` IP tin cậy khác nhau (có `pg_advisory_xact_lock` theo `locationId`).
  - BULK cập nhật nguyên tử theo tổng số đang hỏng quan sát được (`GREATEST(broken_quantity, observed)`), không cộng dồn phình số.
  - Ảnh đính kèm quản lý qua bảng `blob_uploads` (ràng buộc `organization_id`, `device_hash`, `used_at`), lưu tại Vercel Blob.
  - Sơ đồ phòng máy `/rooms/[id]/seats` (4×30, `is_estimated = true` cho F2.05 & F2.09, nhóm `Dãy 1..4`) và trang quản lý báo cáo `/faults`.
- **Phần 2C (Kiểm kê, Thông báo & Cron dọn dẹp)**:
  - Đợt kiểm kê `inventory_sessions` (ràng buộc tối đa 1 đợt `OPEN`/`SUBMITTED` trên cùng vị trí) và `inventory_records` chụp snapshot lúc mở đợt.
  - Màn hình `/inventory` và `/inventory/[id]` (lưu nháp theo lô, đánh dấu cả dãy, xuất CSV UTF-8 BOM, áp dụng thủ công trong 1 transaction).
  - Thông báo trong ứng dụng `notifications` gộp theo `dedupe_key` khi chưa đọc, hiển thị ở chuông Topbar.
  - Cron hằng ngày `/api/cron/cleanup` (`vercel.json`) bảo vệ bằng `CRON_SECRET`.

## 2. Kết quả kiểm tra trên Neon thật & Test tự động
- `submitFaultReport` (120 máy): **5394 ms**; `resolveFaultGroup` (`FIX` 120 máy): **4396 ms**.
- Phần 0 đồng thời trên Neon: 3 báo cáo ẩn danh đồng thời từ 3 thiết bị/3 IP -> đúng 1 lần chuyển `FAULTY`, cả 3 `CORROBORATED`; BULK song song không phình số.
- Phần 2C đồng thời trên Neon: 2 đợt `OPEN` song song cùng phòng -> đúng 1 thành công, 1 bị từ chối; `applyInventorySession` (121 dòng F2.09): **3936 ms**; thông báo gộp `dedupeKey`: 1 dòng `count = 2`; cron idempotent.
- Dung lượng các bảng Stage 2A/2B trên Neon: **1032.0 KB** (tổng DB 13.02 MB trước khi chạy thêm 2C).

## 3. Hạn chế đã biết & Câu hỏi mở
- Mạng Wi-Fi dùng chung của trường khiến nhiều thiết bị có cùng `ip_hash`; khi đó đồng thuận ẩn danh cần ít nhất 1 thiết bị từ mạng khác hoặc nhân viên xác nhận thủ công.
- Sơ đồ 4 dãy × 30 máy của F2.05 và F2.09 đang ở trạng thái giả định chờ khảo sát (`is_estimated = true`).
