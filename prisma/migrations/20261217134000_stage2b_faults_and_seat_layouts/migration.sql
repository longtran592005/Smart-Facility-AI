-- CreateEnum
CREATE TYPE "FaultTrust" AS ENUM ('VERIFIED', 'UNVERIFIED', 'CORROBORATED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FaultStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'FIXED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FaultSource" AS ENUM ('QR', 'WEB', 'CHAT_FUTURE');

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "min_available_threshold" INTEGER;

-- CreateTable
CREATE TABLE "issue_types" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "applies_to_category_id" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issue_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fault_reports" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "reporter_user_id" TEXT,
    "device_hash" TEXT NOT NULL,
    "issue_type_id" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "trust" "FaultTrust" NOT NULL,
    "status" "FaultStatus" NOT NULL DEFAULT 'NEW',
    "source" "FaultSource" NOT NULL,
    "resolution_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "fault_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fault_report_items" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "asset_id" TEXT,
    "category_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fault_report_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fault_attachments" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "blob_url" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "content_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fault_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_layouts" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "cols" INTEGER NOT NULL,
    "orientation" TEXT NOT NULL DEFAULT 'FRONT_TO_BACK',
    "row_labels" JSONB,
    "is_estimated" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seat_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_positions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "layout_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "row_index" INTEGER NOT NULL,
    "col_index" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seat_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_groups" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group_type" TEXT NOT NULL DEFAULT 'ROW',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_group_members" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "issue_types_organization_id_idx" ON "issue_types"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "issue_types_organization_id_code_key" ON "issue_types"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "issue_types_id_organization_id_key" ON "issue_types"("id", "organization_id");

-- CreateIndex
CREATE INDEX "fault_reports_organization_id_created_at_idx" ON "fault_reports"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "fault_reports_location_id_status_idx" ON "fault_reports"("location_id", "status");

-- CreateIndex
CREATE INDEX "fault_reports_device_hash_issue_type_id_created_at_idx" ON "fault_reports"("device_hash", "issue_type_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fault_reports_id_organization_id_key" ON "fault_reports"("id", "organization_id");

-- CreateIndex
CREATE INDEX "fault_report_items_organization_id_idx" ON "fault_report_items"("organization_id");

-- CreateIndex
CREATE INDEX "fault_report_items_report_id_idx" ON "fault_report_items"("report_id");

-- CreateIndex
CREATE INDEX "fault_report_items_asset_id_idx" ON "fault_report_items"("asset_id");

-- CreateIndex
CREATE INDEX "fault_report_items_category_id_idx" ON "fault_report_items"("category_id");

-- CreateIndex
CREATE INDEX "fault_attachments_organization_id_idx" ON "fault_attachments"("organization_id");

-- CreateIndex
CREATE INDEX "fault_attachments_report_id_idx" ON "fault_attachments"("report_id");

-- CreateIndex
CREATE INDEX "seat_layouts_organization_id_idx" ON "seat_layouts"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_layouts_location_id_key" ON "seat_layouts"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_layouts_location_id_organization_id_key" ON "seat_layouts"("location_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_layouts_id_organization_id_key" ON "seat_layouts"("id", "organization_id");

-- CreateIndex
CREATE INDEX "seat_positions_organization_id_idx" ON "seat_positions"("organization_id");

-- CreateIndex
CREATE INDEX "seat_positions_layout_id_idx" ON "seat_positions"("layout_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_positions_asset_id_key" ON "seat_positions"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_positions_asset_id_organization_id_key" ON "seat_positions"("asset_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_positions_layout_id_row_index_col_index_key" ON "seat_positions"("layout_id", "row_index", "col_index");

-- CreateIndex
CREATE INDEX "asset_groups_organization_id_location_id_idx" ON "asset_groups"("organization_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_groups_organization_id_location_id_code_key" ON "asset_groups"("organization_id", "location_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "asset_groups_id_organization_id_key" ON "asset_groups"("id", "organization_id");

-- CreateIndex
CREATE INDEX "asset_group_members_organization_id_idx" ON "asset_group_members"("organization_id");

-- CreateIndex
CREATE INDEX "asset_group_members_asset_id_idx" ON "asset_group_members"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_group_members_group_id_asset_id_key" ON "asset_group_members"("group_id", "asset_id");

-- AddForeignKey
ALTER TABLE "issue_types" ADD CONSTRAINT "issue_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (PostgreSQL 15+: chỉ đặt NULL cho reporter_user_id, giữ nguyên organization_id NOT NULL)
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_reporter_user_id_organization_id_fkey" FOREIGN KEY ("reporter_user_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE SET NULL ("reporter_user_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_issue_type_id_organization_id_fkey" FOREIGN KEY ("issue_type_id", "organization_id") REFERENCES "issue_types"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_report_items" ADD CONSTRAINT "fault_report_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_report_items" ADD CONSTRAINT "fault_report_items_report_id_organization_id_fkey" FOREIGN KEY ("report_id", "organization_id") REFERENCES "fault_reports"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_report_items" ADD CONSTRAINT "fault_report_items_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_report_items" ADD CONSTRAINT "fault_report_items_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_attachments" ADD CONSTRAINT "fault_attachments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fault_attachments" ADD CONSTRAINT "fault_attachments_report_id_organization_id_fkey" FOREIGN KEY ("report_id", "organization_id") REFERENCES "fault_reports"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_layouts" ADD CONSTRAINT "seat_layouts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_layouts" ADD CONSTRAINT "seat_layouts_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_positions" ADD CONSTRAINT "seat_positions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_positions" ADD CONSTRAINT "seat_positions_layout_id_organization_id_fkey" FOREIGN KEY ("layout_id", "organization_id") REFERENCES "seat_layouts"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_positions" ADD CONSTRAINT "seat_positions_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_groups" ADD CONSTRAINT "asset_groups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_groups" ADD CONSTRAINT "asset_groups_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_group_members" ADD CONSTRAINT "asset_group_members_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_group_members" ADD CONSTRAINT "asset_group_members_group_id_organization_id_fkey" FOREIGN KEY ("group_id", "organization_id") REFERENCES "asset_groups"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_group_members" ADD CONSTRAINT "asset_group_members_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- RÀNG BUỘC CHECK CHO PHẦN 2B
-- ============================================================================

-- 1. Số lượng trong fault_report_items phải > 0; nếu là tài sản định danh (asset_id IS NOT NULL) thì quantity = 1
ALTER TABLE "fault_report_items"
  ADD CONSTRAINT "fault_report_items_quantity_chk"
  CHECK ("quantity" > 0 AND ("asset_id" IS NULL OR "quantity" = 1));

-- 2. Kích thước lưới seat_layouts >= 1 và tọa độ seat_positions >= 1
ALTER TABLE "seat_layouts"
  ADD CONSTRAINT "seat_layouts_dimensions_chk"
  CHECK ("rows" >= 1 AND "cols" >= 1);

ALTER TABLE "seat_positions"
  ADD CONSTRAINT "seat_positions_coords_chk"
  CHECK ("row_index" >= 1 AND "col_index" >= 1);
