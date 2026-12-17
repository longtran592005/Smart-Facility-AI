# Cơ chế Rate Limit (PostgreSQL)

Hệ thống dùng bảng `rate_limits` trong PostgreSQL với câu lệnh nguyên tử:

```sql
INSERT INTO "rate_limits" ("id", "key", "window_start", "count", "created_at")
VALUES ($1, $2, $3, 1, NOW())
ON CONFLICT ("key", "window_start")
DO UPDATE SET "count" = LEAST("rate_limits"."count" + 1, $4)
WHERE "rate_limits"."count" < $4
RETURNING "count"
```

## 1. Xác định IP tin cậy
- Chỉ đọc header do nền tảng Vercel đặt và chống giả mạo: `x-vercel-forwarded-for` (lấy IP đầu tiên hợp lệ) và `x-real-ip`.
- Không tin `x-forwarded-for` do client có thể tự gửi/giả mạo.
- Lưu ý: `x-vercel-forwarded-for` chỉ đáng tin khi Vercel là lớp ngoài cùng tiếp nhận trực tiếp traffic từ internet (không đặt thêm CDN/proxy tự quản lý ở phía trước làm ghi đè/che khuất IP thực).
- Khi không có IP hợp lệ (môi trường không qua proxy), hệ thống dùng khóa dự phòng `"ip:no-trusted-ip"` với hạn mức chặt hơn (không bỏ qua rate limit). **Hạn chế đã biết**: khóa dự phòng này dùng chung cho mọi request không có IP tin cậy nên có thể ảnh hưởng chéo nếu chạy sau một proxy nội bộ không gắn header chuẩn; hệ thống ghi nhận bộ đếm `metric:no-trusted-ip` trong `rate_limits` để theo dõi thực nghiệm.
- IP được băm bằng `HMAC-SHA256` với `RATE_LIMIT_SALT` (bắt buộc khai báo, không lưu IP thô).

## 2. Cửa sổ cố định & Hai cửa sổ cho báo hỏng ẩn danh
- Bộ đếm dùng **cửa sổ cố định (fixed window)** theo `Math.floor(nowMs / windowMs) * windowMs`.
- Để hạn chế hiệu ứng biên cửa sổ cố định và spam kéo dài, API báo hỏng ẩn danh áp dụng **hai cửa sổ** cho IP (ngắn hạn `ipLimit` / `ipWindowSeconds` và theo giờ `ipHourlyLimit` / `ipHourlyWindowSeconds`), kết hợp giới hạn theo thiết bị (`deviceLimit`), theo đối tượng (`targetLimit`), và khóa tổng toàn hệ thống `"global:fault-report"` (`globalFaultReportLimit`).
- Trang công khai `/q/[token]` áp dụng rate limit theo IP băm (`qrViewLimit` / `qrViewWindowSeconds`, mặc định 60 lần/phút) **trước** khi truy vấn tra token.
- Mọi ngưỡng lưu trong `app_settings` (khóa `rate_limit_config`).

## 3. Giảm ghi DB khi bị spam & dọn dữ liệu
- Khi `count` chạm trần `cap = limit + 1`, điều kiện `WHERE count < cap` ngăn ghi đĩa tiếp tục cho các request vượt ngưỡng liên tiếp.
- Cron hằng ngày xóa các bản ghi `rate_limits` cũ hơn `retentionDays` (mặc định 2 ngày).
- **Hạn chế đối với đồng thuận ẩn danh (Corroboration)**:
  - Trên mạng Wi-Fi dùng chung của trường/phòng máy, nhiều sinh viên dùng chung một IP public (`ip_hash` giống nhau), nên điều kiện `minDistinctIps >= 2` có thể yêu cầu có thêm thiết bị từ mạng khác (ví dụ 4G/5G) hoặc chờ nhân viên xác nhận thủ công (`fault.manage`).
  - Cookie `sf_device_id` lưu ở trình duyệt nên người dùng có thể xóa cookie hoặc mở tab ẩn danh để đổi `device_hash`; vì vậy hệ thống kết hợp cả ngưỡng `minDistinctIps` (trừ nhánh `ip:no-trusted-ip`) và `thresholdDevices` để chống giả mạo đồng thuận.
