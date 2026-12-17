# Smart Facility AI

Hệ thống quản lý cơ sở vật chất cho **Trường Đại học Thái Bình** (khởi đầu từ Tòa F, sẵn sàng mở rộng sang các tòa khác, ký túc xá và nhiều cơ sở).

- **Kiến trúc**: Modular Monolith trên Next.js App Router + TypeScript `strict` + Tailwind CSS + shadcn/ui.
- **Cơ sở dữ liệu**: PostgreSQL 15+ (Neon qua Vercel Marketplace) + Prisma ORM (`@prisma/adapter-neon`).
- **Xác thực & phân quyền**: Better Auth (email + mật khẩu, tắt tự đăng ký công khai) + phân quyền theo cặp `vai trò × phạm vi` dựa trên `locations.path`.
- **Ngôn ngữ**: Tiếng Việt mặc định (`next-intl`, tệp `messages/vi.json`).

---

## 1. Yêu cầu môi trường

- **Node.js**: >= 20 (khuyến nghị Node 24 LTS)
- **PostgreSQL**: **15 trở lên** (bắt buộc để hỗ trợ `ON DELETE SET NULL ("department_id")` trên khóa ngoại phức hợp `(department_id, organization_id)` ở bảng `users`; Neon mặc định dùng PostgreSQL 16/17).

---

## 2. Cấu trúc dự án

```text
├── prisma/
│   ├── schema.prisma           # Lược đồ database (snake_case @@map)
│   ├── migrations/             # Lịch sử migration (chỉ dùng prisma migrate)
│   ├── seed-base.ts            # Seed nền (tổ chức, quyền, vai trò, danh mục, admin)
│   ├── seed-toa-f.ts           # Seed dữ liệu Tòa F (58 phòng, 240 PC, 240 tồn kho mẫu)
│   └── seed-demo-users.ts      # Seed 2 tài khoản demo (tùy chọn)
├── messages/vi.json            # Chuỗi giao diện tiếng Việt
├── scripts/                    # Script kiểm tra ràng buộc DB & tranh chấp song song
├── src/
│   ├── app/                    # App Router pages & API routes
│   ├── components/             # UI components & AppShell (Sidebar, Topbar, ScopeSelector)
│   ├── lib/                    # db.ts, auth.ts, audit.ts, constants.ts, permissions.ts, env.ts
│   └── modules/
│       ├── auth/               # Đăng nhập, đổi mật khẩu, RBAC theo phạm vi, vai trò, người dùng
│       ├── locations/          # Cây vị trí, chuyển cha (reparent), sinh phòng hàng loạt
│       ├── catalog/            # Loại phòng, loại vị trí, trạng thái, mẫu phòng
│       └── assets/             # Loại tài sản (attribute_schema), danh sách & sinh dải tài sản
└── vercel.json                 # Cấu hình framework Next.js & vùng iad1 (khớp Neon us-east-1)
```

---

## 3. Chạy trên máy local

1. **Cài đặt thư viện & sinh Prisma Client**:
   ```bash
   npm ci
   ```
2. **Tạo tệp biến môi trường**:
   ```bash
   cp .env.example .env.local
   ```
   Điền đầy đủ các biến trong `.env.local`:
   - `DATABASE_URL`: chuỗi kết nối PostgreSQL có connection pooling (`-pooler`) dùng cho runtime.
   - `DIRECT_URL`: chuỗi kết nối PostgreSQL trực tiếp (không pooler) dùng cho Prisma CLI migration.
   - `BETTER_AUTH_SECRET`: chuỗi bí mật ngẫu nhiên tối thiểu 32 ký tự.
   - `BETTER_AUTH_URL`: `http://localhost:3000`
   - `NEXT_PUBLIC_APP_URL`: `http://localhost:3000`
   - `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`: dùng khi chạy script seed nền.
3. **Áp dụng migration lên database**:
   ```bash
   npx prisma migrate deploy
   ```
4. **Chạy server phát triển**:
   ```bash
   npm run dev
   ```

---

## 4. Hướng dẫn Seed dữ liệu

> **Lưu ý quan trọng**: Các script seed (`db:seed:base`, `db:seed:toa-f`, `db:seed:demo-users`) **chỉ chạy từ máy local hoặc CI**, **KHÔNG** chạy bên trong hàm serverless của Vercel. Tất cả script seed đều idempotent (có thể chạy lại an toàn mà không tạo trùng dữ liệu).

Chạy đúng theo thứ tự sau (sau khi đã `npx prisma migrate deploy`):

1. **Bước 1 — Seed nền** (bắt buộc khai báo `SEED_ADMIN_EMAIL` và `SEED_ADMIN_PASSWORD` trong `.env.local` hoặc môi trường):
   ```bash
   npm run db:seed:base
   ```
   *Tạo tổ chức `tdhtb`, 10 quyền chuẩn, 5 vai trò hệ thống, loại vị trí, loại phòng, trạng thái hệ thống, loại tài sản, mẫu phòng chuẩn/phòng máy, và tài khoản admin (`must_change_password = true`).*

2. **Bước 2 — Seed dữ liệu Tòa F** (phụ thuộc `db:seed:base`):
   ```bash
   npm run db:seed:toa-f
   ```
   *Tạo Cơ sở chính → Tòa F → 5 tầng → 58 phòng (gồm 48 phòng học `F3.01`–`F5.16` sinh từ mẫu chuẩn, 2 phòng máy `F2.05` và `F2.09` với 240 máy tính, 1 phòng máy tầng 1 chờ xác nhận, và các phòng chức năng khác).*

3. **Bước 3 — Seed tài khoản demo kiểm thử phân quyền (tùy chọn)**:
   Khai báo thêm `SEED_DEMO_PASSWORD` trong `.env.local`, rồi chạy:
   ```bash
   npm run db:seed:demo-users
   ```
   *Tạo 2 tài khoản gắn nhãn `[Demo]`: `demo.manager@tbu.edu.vn` (phạm vi Tòa F) và `demo.tech@tbu.edu.vn` (phạm vi Tầng 2).*

---

## 5. Triển khai trên Vercel & Kết nối Neon

### Kết nối Neon qua Vercel Marketplace
1. Trên **Vercel Dashboard → Project → Integrations / Storage**, thêm **Neon** (chọn vùng **US East `us-east-1`**, khớp với `"regions": ["iad1"]` trong `vercel.json`).
2. Kết nối Neon với dự án Vercel để lấy hai chuỗi kết nối:
   - Pooled connection string → gán vào `DATABASE_URL`
   - Direct/Unpooled connection string → gán vào `DIRECT_URL`

### Danh sách biến môi trường cần đặt trên Vercel
Trong **Project Settings → Environment Variables** (cho Production & Preview):

| Tên biến | Bắt buộc | Mô tả |
| --- | :---: | --- |
| `DATABASE_URL` | ✓ | Chuỗi kết nối Neon có pooling (`-pooler`) cho runtime |
| `DIRECT_URL` | ✓ | Chuỗi kết nối Neon trực tiếp (không pooler) cho Prisma migration |
| `BETTER_AUTH_SECRET` | ✓ | Chuỗi bí mật >= 32 ký tự |
| `BETTER_AUTH_URL` | ✓ | URL triển khai trên Vercel (vd `https://ten-du-an.vercel.app`) |
| `NEXT_PUBLIC_APP_URL` | ✓ | Giá trị giống `BETTER_AUTH_URL` |

### Chạy migration khi deploy
Lệnh `npm run build` trên Vercel chỉ chạy `prisma generate && next build` (không tự động sửa schema database). Khi có migration mới:
- Chạy `npx prisma migrate deploy` từ máy local/CI (trỏ tới `DIRECT_URL` của database đích) **hoặc** cấu hình **Build Command** trên Vercel nếu muốn chạy tự động khi deploy:
  ```bash
  npx prisma migrate deploy && npm run build
  ```
  *(Khuyến nghị chạy `npx prisma migrate deploy` ở bước CI/release riêng trước khi promote production).*

---

## 6. Kiểm tra chất lượng

```bash
npm run lint
npm test
npm run build
```
