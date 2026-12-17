-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "public_token" TEXT;

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "public_token" TEXT;

-- CreateTable
CREATE TABLE "rate_limits" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rate_limits_window_start_idx" ON "rate_limits"("window_start");

-- CreateIndex
CREATE UNIQUE INDEX "rate_limits_key_window_start_key" ON "rate_limits"("key", "window_start");

-- CreateIndex
CREATE UNIQUE INDEX "assets_public_token_key" ON "assets"("public_token");

-- CreateIndex
CREATE INDEX "assets_public_token_idx" ON "assets"("public_token");

-- CreateIndex
CREATE UNIQUE INDEX "locations_public_token_key" ON "locations"("public_token");

-- CreateIndex
CREATE INDEX "locations_public_token_idx" ON "locations"("public_token");
