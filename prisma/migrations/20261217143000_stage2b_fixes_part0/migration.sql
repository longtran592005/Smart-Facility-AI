-- AlterTable
ALTER TABLE "fault_reports" ADD COLUMN     "idempotency_key" TEXT,
ADD COLUMN     "ip_hash" TEXT;

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "min_available_category_id" TEXT;

-- CreateTable
CREATE TABLE "blob_uploads" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "blob_url" TEXT NOT NULL,
    "pathname" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "content_type" TEXT NOT NULL,
    "device_hash" TEXT NOT NULL,
    "ip_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMP(3),

    CONSTRAINT "blob_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "blob_uploads_organization_id_used_at_created_at_idx" ON "blob_uploads"("organization_id", "used_at", "created_at");

-- CreateIndex
CREATE INDEX "blob_uploads_device_hash_idx" ON "blob_uploads"("device_hash");

-- CreateIndex
CREATE UNIQUE INDEX "blob_uploads_id_organization_id_key" ON "blob_uploads"("id", "organization_id");

-- CreateIndex
CREATE INDEX "fault_reports_location_id_created_at_idx" ON "fault_reports"("location_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fault_reports_organization_id_idempotency_key_key" ON "fault_reports"("organization_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_min_available_category_id_organization_id_fkey" FOREIGN KEY ("min_available_category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blob_uploads" ADD CONSTRAINT "blob_uploads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK: Nếu đặt ngưỡng tối thiểu cho phòng thì bắt buộc phải chọn loại tài sản cần đếm
ALTER TABLE "locations"
  ADD CONSTRAINT "locations_min_available_threshold_chk"
  CHECK ("min_available_threshold" IS NULL OR "min_available_category_id" IS NOT NULL);
