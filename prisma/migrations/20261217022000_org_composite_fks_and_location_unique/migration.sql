-- DropForeignKey
ALTER TABLE "asset_movements" DROP CONSTRAINT "asset_movements_asset_id_fkey";

-- DropForeignKey
ALTER TABLE "asset_movements" DROP CONSTRAINT "asset_movements_category_id_fkey";

-- DropForeignKey
ALTER TABLE "asset_movements" DROP CONSTRAINT "asset_movements_from_location_id_fkey";

-- DropForeignKey
ALTER TABLE "asset_movements" DROP CONSTRAINT "asset_movements_performed_by_fkey";

-- DropForeignKey
ALTER TABLE "asset_movements" DROP CONSTRAINT "asset_movements_to_location_id_fkey";

-- DropForeignKey
ALTER TABLE "asset_stocks" DROP CONSTRAINT "asset_stocks_category_id_fkey";

-- DropForeignKey
ALTER TABLE "asset_stocks" DROP CONSTRAINT "asset_stocks_location_id_fkey";

-- DropForeignKey
ALTER TABLE "assets" DROP CONSTRAINT "assets_category_id_fkey";

-- DropForeignKey
ALTER TABLE "assets" DROP CONSTRAINT "assets_location_id_fkey";

-- DropForeignKey
ALTER TABLE "user_scopes" DROP CONSTRAINT "user_scopes_location_id_fkey";

-- DropForeignKey
ALTER TABLE "user_scopes" DROP CONSTRAINT "user_scopes_role_id_fkey";

-- DropForeignKey
ALTER TABLE "user_scopes" DROP CONSTRAINT "user_scopes_user_id_fkey";

-- DropIndex
DROP INDEX "locations_organization_id_code_key";

-- CreateIndex
CREATE UNIQUE INDEX "asset_categories_id_organization_id_key" ON "asset_categories"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "assets_id_organization_id_key" ON "assets"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "location_types_id_organization_id_key" ON "location_types"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "locations_organization_id_parent_id_code_key" ON "locations"("organization_id", "parent_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "locations_organization_id_path_key" ON "locations"("organization_id", "path");

-- CreateIndex
CREATE UNIQUE INDEX "locations_id_organization_id_key" ON "locations"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_id_organization_id_key" ON "roles"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_types_id_organization_id_key" ON "room_types"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_id_organization_id_key" ON "users"("id", "organization_id");

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_user_id_organization_id_fkey" FOREIGN KEY ("user_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_role_id_organization_id_fkey" FOREIGN KEY ("role_id", "organization_id") REFERENCES "roles"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_stocks" ADD CONSTRAINT "asset_stocks_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_stocks" ADD CONSTRAINT "asset_stocks_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movements" ADD CONSTRAINT "asset_movements_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movements" ADD CONSTRAINT "asset_movements_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movements" ADD CONSTRAINT "asset_movements_from_location_id_organization_id_fkey" FOREIGN KEY ("from_location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movements" ADD CONSTRAINT "asset_movements_to_location_id_organization_id_fkey" FOREIGN KEY ("to_location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_movements" ADD CONSTRAINT "asset_movements_performed_by_organization_id_fkey" FOREIGN KEY ("performed_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- PHẦN SQL BỔ SUNG THỦ CÔNG
-- ============================================================================

-- Partial unique index cho node gốc của locations khi parent_id IS NULL
-- Lý do: PostgreSQL coi các giá trị NULL là khác nhau trong UNIQUE(organization_id, parent_id, code),
-- nên không chặn được 2 node gốc (parent_id IS NULL) có cùng code trong cùng một tổ chức.
CREATE UNIQUE INDEX "locations_organization_id_root_code_key"
  ON "locations" ("organization_id", "code")
  WHERE "parent_id" IS NULL;
