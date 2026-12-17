-- Cài đặt extension btree_gist để dùng toán tử "=" trên kiểu text (location_id, asset_id)
-- kết hợp với toán tử "&&" trên tstzrange trong ràng buộc EXCLUDE USING gist chống trùng lịch.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateEnum
CREATE TYPE "AllocationStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- Cài đặt extension btree_gist để dùng toán tử "=" trên kiểu text (location_id, asset_id)
-- kết hợp với toán tử "&&" trên tstzrange trong ràng buộc EXCLUDE USING gist chống trùng lịch.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateEnum
CREATE TYPE "RoomRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- Cài đặt extension btree_gist để dùng toán tử "=" trên kiểu text (location_id, asset_id)
-- kết hợp với toán tử "&&" trên tstzrange trong ràng buộc EXCLUDE USING gist chống trùng lịch.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateEnum
CREATE TYPE "AllocationAssetStatus" AS ENUM ('BORROWED', 'RETURNED');

-- AlterTable
ALTER TABLE "asset_categories" ADD COLUMN     "is_portable" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "capacity" INTEGER;

-- AlterTable
ALTER TABLE "system_statuses" ADD COLUMN     "blocks_allocation" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "party_types" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "party_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parties" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "party_type_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department_id" TEXT,
    "headcount" INTEGER,
    "user_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_purposes" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "allocation_purposes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_periods" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "period_number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_series" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "purpose_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "headcount" INTEGER,
    "day_of_week" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "week_count" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_requests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "requester_user_id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "purpose_id" TEXT NOT NULL,
    "preferred_location_id" TEXT,
    "title" TEXT NOT NULL,
    "headcount" INTEGER,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "recurrence_rule" JSONB,
    "required_categories" JSONB,
    "status" "RoomRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" TEXT,
    "decision_reason" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_allocations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "purpose_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "headcount" INTEGER,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "AllocationStatus" NOT NULL DEFAULT 'CONFIRMED',
    "series_id" TEXT,
    "request_id" TEXT,
    "created_by" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_assets" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "allocation_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "AllocationAssetStatus" NOT NULL DEFAULT 'BORROWED',
    "returned_at" TIMESTAMP(3),
    "return_condition" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "party_types_organization_id_idx" ON "party_types"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "party_types_organization_id_code_key" ON "party_types"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "party_types_id_organization_id_key" ON "party_types"("id", "organization_id");

-- CreateIndex
CREATE INDEX "parties_organization_id_is_active_idx" ON "parties"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "parties_organization_id_code_key" ON "parties"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "parties_id_organization_id_key" ON "parties"("id", "organization_id");

-- CreateIndex
CREATE INDEX "allocation_purposes_organization_id_idx" ON "allocation_purposes"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_purposes_organization_id_code_key" ON "allocation_purposes"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_purposes_id_organization_id_key" ON "allocation_purposes"("id", "organization_id");

-- CreateIndex
CREATE INDEX "class_periods_organization_id_idx" ON "class_periods"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_periods_organization_id_period_number_key" ON "class_periods"("organization_id", "period_number");

-- CreateIndex
CREATE INDEX "allocation_series_organization_id_location_id_idx" ON "allocation_series"("organization_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_series_id_organization_id_key" ON "allocation_series"("id", "organization_id");

-- CreateIndex
CREATE INDEX "room_requests_organization_id_status_starts_at_idx" ON "room_requests"("organization_id", "status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_requests_id_organization_id_key" ON "room_requests"("id", "organization_id");

-- CreateIndex
CREATE INDEX "room_allocations_organization_id_location_id_starts_at_ends_idx" ON "room_allocations"("organization_id", "location_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "room_allocations_series_id_idx" ON "room_allocations"("series_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_allocations_id_organization_id_key" ON "room_allocations"("id", "organization_id");

-- CreateIndex
CREATE INDEX "allocation_assets_organization_id_asset_id_starts_at_ends_a_idx" ON "allocation_assets"("organization_id", "asset_id", "starts_at", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_assets_allocation_id_asset_id_key" ON "allocation_assets"("allocation_id", "asset_id");

-- AddForeignKey
ALTER TABLE "party_types" ADD CONSTRAINT "party_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_party_type_id_organization_id_fkey" FOREIGN KEY ("party_type_id", "organization_id") REFERENCES "party_types"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_department_id_organization_id_fkey" FOREIGN KEY ("department_id", "organization_id") REFERENCES "departments"("id", "organization_id") ON DELETE SET NULL ("department_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_user_id_organization_id_fkey" FOREIGN KEY ("user_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE SET NULL ("user_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_purposes" ADD CONSTRAINT "allocation_purposes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_periods" ADD CONSTRAINT "class_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_series" ADD CONSTRAINT "allocation_series_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_series" ADD CONSTRAINT "allocation_series_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_series" ADD CONSTRAINT "allocation_series_party_id_organization_id_fkey" FOREIGN KEY ("party_id", "organization_id") REFERENCES "parties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_series" ADD CONSTRAINT "allocation_series_purpose_id_organization_id_fkey" FOREIGN KEY ("purpose_id", "organization_id") REFERENCES "allocation_purposes"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_series" ADD CONSTRAINT "allocation_series_created_by_organization_id_fkey" FOREIGN KEY ("created_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_requester_user_id_organization_id_fkey" FOREIGN KEY ("requester_user_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_party_id_organization_id_fkey" FOREIGN KEY ("party_id", "organization_id") REFERENCES "parties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_purpose_id_organization_id_fkey" FOREIGN KEY ("purpose_id", "organization_id") REFERENCES "allocation_purposes"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_preferred_location_id_organization_id_fkey" FOREIGN KEY ("preferred_location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE SET NULL ("preferred_location_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_requests" ADD CONSTRAINT "room_requests_decided_by_organization_id_fkey" FOREIGN KEY ("decided_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE SET NULL ("decided_by") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_party_id_organization_id_fkey" FOREIGN KEY ("party_id", "organization_id") REFERENCES "parties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_purpose_id_organization_id_fkey" FOREIGN KEY ("purpose_id", "organization_id") REFERENCES "allocation_purposes"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_series_id_organization_id_fkey" FOREIGN KEY ("series_id", "organization_id") REFERENCES "allocation_series"("id", "organization_id") ON DELETE SET NULL ("series_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_request_id_organization_id_fkey" FOREIGN KEY ("request_id", "organization_id") REFERENCES "room_requests"("id", "organization_id") ON DELETE SET NULL ("request_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_allocations" ADD CONSTRAINT "room_allocations_created_by_organization_id_fkey" FOREIGN KEY ("created_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_assets" ADD CONSTRAINT "allocation_assets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_assets" ADD CONSTRAINT "allocation_assets_allocation_id_organization_id_fkey" FOREIGN KEY ("allocation_id", "organization_id") REFERENCES "room_allocations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_assets" ADD CONSTRAINT "allocation_assets_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================================
-- RÀNG BUỘC CHECK & EXCLUDE USING gist CHO PHẦN 3B
-- ============================================================================
ALTER TABLE "locations"
  ADD CONSTRAINT "locations_capacity_chk"
  CHECK ("capacity" IS NULL OR "capacity" > 0);

ALTER TABLE "room_allocations"
  ADD CONSTRAINT "room_allocations_time_chk"
  CHECK ("ends_at" > "starts_at");

ALTER TABLE "room_requests"
  ADD CONSTRAINT "room_requests_time_chk"
  CHECK ("ends_at" > "starts_at");

ALTER TABLE "allocation_assets"
  ADD CONSTRAINT "allocation_assets_time_chk"
  CHECK ("ends_at" > "starts_at");

-- Chống trùng lịch phòng ở tầng database cho mọi phân phòng đang CONFIRMED
ALTER TABLE "room_allocations"
  ADD CONSTRAINT "room_allocations_no_overlap_excl"
  EXCLUDE USING gist (
    "location_id" WITH =,
    tstzrange("starts_at", "ends_at") WITH &&
  )
  WHERE ("status" = 'CONFIRMED');

-- Chống mượn trùng thiết bị di động ở tầng database cho mọi lượt đang BORROWED
ALTER TABLE "allocation_assets"
  ADD CONSTRAINT "allocation_assets_no_overlap_excl"
  EXCLUDE USING gist (
    "asset_id" WITH =,
    tstzrange("starts_at", "ends_at") WITH &&
  )
  WHERE ("status" = 'BORROWED');
