-- CreateEnum
CREATE TYPE "InventorySessionStatus" AS ENUM ('OPEN', 'SUBMITTED', 'APPLIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InventoryRecordResult" AS ENUM ('OK', 'MISSING', 'FAULTY', 'MISPLACED', 'EXTRA', 'UNCOUNTED');

-- CreateTable
CREATE TABLE "inventory_sessions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "status" "InventorySessionStatus" NOT NULL DEFAULT 'OPEN',
    "created_by" TEXT NOT NULL,
    "submitted_by" TEXT,
    "applied_by" TEXT,
    "note" TEXT,
    "submitted_at" TIMESTAMP(3),
    "applied_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_records" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "asset_id" TEXT,
    "category_id" TEXT NOT NULL,
    "expected_qty" INTEGER NOT NULL,
    "expected_broken_qty" INTEGER,
    "expected_status" TEXT,
    "counted_qty" INTEGER,
    "counted_broken_qty" INTEGER,
    "result" "InventoryRecordResult" NOT NULL DEFAULT 'UNCOUNTED',
    "misplaced_location_id" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_sessions_organization_id_status_idx" ON "inventory_sessions"("organization_id", "status");

-- CreateIndex
CREATE INDEX "inventory_sessions_location_id_status_idx" ON "inventory_sessions"("location_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_sessions_id_organization_id_key" ON "inventory_sessions"("id", "organization_id");

-- CreateIndex
CREATE INDEX "inventory_records_organization_id_session_id_idx" ON "inventory_records"("organization_id", "session_id");

-- CreateIndex
CREATE INDEX "inventory_records_session_id_location_id_idx" ON "inventory_records"("session_id", "location_id");

-- CreateIndex
CREATE INDEX "inventory_records_asset_id_idx" ON "inventory_records"("asset_id");

-- CreateIndex
CREATE INDEX "notifications_organization_id_user_id_read_at_created_at_idx" ON "notifications"("organization_id", "user_id", "read_at", "created_at");

-- AddForeignKey
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_created_by_organization_id_fkey" FOREIGN KEY ("created_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_submitted_by_organization_id_fkey" FOREIGN KEY ("submitted_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_applied_by_organization_id_fkey" FOREIGN KEY ("applied_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_session_id_organization_id_fkey" FOREIGN KEY ("session_id", "organization_id") REFERENCES "inventory_sessions"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_records" ADD CONSTRAINT "inventory_records_misplaced_location_id_organization_id_fkey" FOREIGN KEY ("misplaced_location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_organization_id_fkey" FOREIGN KEY ("user_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- INDEX MỘT PHẦN & RÀNG BUỘC CHECK CHO PHẦN 2C
-- ============================================================================

-- 1. Mỗi phòng/vị trí chỉ có tối đa một đợt kiểm kê đang OPEN hoặc SUBMITTED tại một thời điểm
CREATE UNIQUE INDEX "inventory_sessions_open_submitted_unique"
  ON "inventory_sessions"("organization_id", "location_id")
  WHERE "status" IN ('OPEN', 'SUBMITTED');

-- 2. Gộp thông báo chưa đọc theo (organization_id, user_id, dedupe_key)
CREATE UNIQUE INDEX "notifications_unread_dedupe_unique"
  ON "notifications"("organization_id", "user_id", "dedupe_key")
  WHERE "read_at" IS NULL;

-- 3. Kiểm tra số lượng kiểm kê >= 0 và counted_broken_qty <= counted_qty
ALTER TABLE "inventory_records"
  ADD CONSTRAINT "inventory_records_qty_chk"
  CHECK (
    "expected_qty" >= 0
    AND ("counted_qty" IS NULL OR "counted_qty" >= 0)
    AND ("counted_broken_qty" IS NULL OR ("counted_broken_qty" >= 0 AND ("counted_qty" IS NULL OR "counted_broken_qty" <= "counted_qty")))
  );
