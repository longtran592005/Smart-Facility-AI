# Smart Facility AI

Hệ thống quản lý cơ sở vật chất cho Trường Đại học Thái Bình (Tòa F và mở rộng đa cơ sở), xây dựng theo kiến trúc Modular Monolith trên Next.js App Router + TypeScript strict + PostgreSQL (Neon) + Prisma + Better Auth.

## Yêu cầu môi trường

- **Node.js**: >= 20 (khuyến nghị Node 24 LTS)
- **PostgreSQL**: **15 trở lên** (bắt buộc để hỗ trợ `ON DELETE SET NULL ("department_id")` trên khóa ngoại phức hợp `(department_id, organization_id)` ở bảng `users`; Neon mặc định dùng PostgreSQL 16/17).

## Cài đặt & chạy local

1. Sao chép tệp biến môi trường mẫu:
   ```bash
   cp .env.example .env.local
   ```
2. Điền đầy đủ các biến trong `.env.local`:
   - `DATABASE_URL`: chuỗi kết nối PostgreSQL có connection pooling (`-pooler`) dùng cho runtime.
   - `DIRECT_URL`: chuỗi kết nối PostgreSQL trực tiếp (không pooler) dùng cho Prisma CLI migration.
   - `BETTER_AUTH_SECRET`: chuỗi bí mật ngẫu nhiên tối thiểu 32 ký tự.
   - `BETTER_AUTH_URL` và `NEXT_PUBLIC_APP_URL`: URL ứng dụng (local là `http://localhost:3000`).
3. Cài đặt thư viện và sinh Prisma Client:
   ```bash
   npm ci
   ```
4. Áp dụng migration và chạy ứng dụng:
   ```bash
   npx prisma migrate deploy
   npm run dev
   ```

## Kiểm tra chất lượng

```bash
npm run lint
npm test
npm run build
```

## Triển khai trên Vercel

Trong **Project Settings → Environment Variables** trên Vercel, khai báo đủ các biến sau (cho Production & Preview):
- `DATABASE_URL`
- `DIRECT_URL`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL` (URL production của Vercel, ví dụ `https://<ten-du-an>.vercel.app`)
- `NEXT_PUBLIC_APP_URL` (giá trị tương tự `BETTER_AUTH_URL`)
