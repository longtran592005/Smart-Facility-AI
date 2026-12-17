-- DropForeignKey
ALTER TABLE "locations" DROP CONSTRAINT "locations_parent_id_fkey";

-- DropForeignKey
ALTER TABLE "locations" DROP CONSTRAINT "locations_room_type_id_fkey";

-- DropForeignKey
ALTER TABLE "locations" DROP CONSTRAINT "locations_type_id_fkey";

-- DropForeignKey
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_role_id_fkey";

-- DropForeignKey
ALTER TABLE "room_template_items" DROP CONSTRAINT "room_template_items_category_id_fkey";

-- DropForeignKey
ALTER TABLE "room_template_items" DROP CONSTRAINT "room_template_items_template_id_fkey";

-- DropForeignKey
ALTER TABLE "room_templates" DROP CONSTRAINT "room_templates_room_type_id_fkey";

-- DropForeignKey
ALTER TABLE "users" DROP CONSTRAINT "users_department_id_fkey";

-- CreateIndex
CREATE UNIQUE INDEX "departments_id_organization_id_key" ON "departments"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_templates_id_organization_id_key" ON "room_templates"("id", "organization_id");

-- AddForeignKey (PostgreSQL 15+: chỉ đặt NULL cho cột department_id khi xóa department, giữ nguyên organization_id NOT NULL)
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_organization_id_fkey" FOREIGN KEY ("department_id", "organization_id") REFERENCES "departments"("id", "organization_id") ON DELETE SET NULL ("department_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_organization_id_fkey" FOREIGN KEY ("role_id", "organization_id") REFERENCES "roles"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_parent_id_organization_id_fkey" FOREIGN KEY ("parent_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_type_id_organization_id_fkey" FOREIGN KEY ("type_id", "organization_id") REFERENCES "location_types"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_room_type_id_organization_id_fkey" FOREIGN KEY ("room_type_id", "organization_id") REFERENCES "room_types"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_templates" ADD CONSTRAINT "room_templates_room_type_id_organization_id_fkey" FOREIGN KEY ("room_type_id", "organization_id") REFERENCES "room_types"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_template_items" ADD CONSTRAINT "room_template_items_template_id_organization_id_fkey" FOREIGN KEY ("template_id", "organization_id") REFERENCES "room_templates"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_template_items" ADD CONSTRAINT "room_template_items_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
