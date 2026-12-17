-- CreateEnum
CREATE TYPE "TicketEventType" AS ENUM ('COMMENT', 'STATUS', 'ASSIGN', 'COST');

-- CreateEnum
CREATE TYPE "MaintenanceCostKind" AS ENUM ('LABOR', 'PARTS', 'OTHER');

-- CreateEnum
CREATE TYPE "TicketItemOutcome" AS ENUM ('PENDING', 'FIXED', 'DISPOSED', 'WAITING_PARTS');

-- AlterTable
ALTER TABLE "fault_reports" ADD COLUMN     "ticket_id" TEXT;

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_info" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_counters" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last_seq" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ticket_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_priorities" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ticket_priorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "priority_id" TEXT NOT NULL,
    "target_hours" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_tickets" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "source_fault_report_id" TEXT,
    "created_by" TEXT NOT NULL,
    "assigned_to" TEXT,
    "due_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "accepted_at" TIMESTAMP(3),
    "accepted_by" TEXT,
    "resolution_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_items" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "asset_id" TEXT,
    "category_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "outcome" "TicketItemOutcome" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "type" "TicketEventType" NOT NULL,
    "actor_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_costs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "kind" "MaintenanceCostKind" NOT NULL,
    "amount" BIGINT NOT NULL,
    "supplier_id" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_costs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "suppliers_organization_id_is_active_idx" ON "suppliers"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_id_organization_id_key" ON "suppliers"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_counters_organization_id_year_key" ON "ticket_counters"("organization_id", "year");

-- CreateIndex
CREATE INDEX "ticket_priorities_organization_id_idx" ON "ticket_priorities"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_priorities_organization_id_code_key" ON "ticket_priorities"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_priorities_id_organization_id_key" ON "ticket_priorities"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policies_priority_id_key" ON "sla_policies"("priority_id");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policies_priority_id_organization_id_key" ON "sla_policies"("priority_id", "organization_id");

-- CreateIndex
CREATE INDEX "maintenance_tickets_organization_id_status_priority_idx" ON "maintenance_tickets"("organization_id", "status", "priority");

-- CreateIndex
CREATE INDEX "maintenance_tickets_location_id_status_idx" ON "maintenance_tickets"("location_id", "status");

-- CreateIndex
CREATE INDEX "maintenance_tickets_assigned_to_status_idx" ON "maintenance_tickets"("assigned_to", "status");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_tickets_organization_id_code_key" ON "maintenance_tickets"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_tickets_id_organization_id_key" ON "maintenance_tickets"("id", "organization_id");

-- CreateIndex
CREATE INDEX "ticket_items_organization_id_ticket_id_idx" ON "ticket_items"("organization_id", "ticket_id");

-- CreateIndex
CREATE INDEX "ticket_items_asset_id_idx" ON "ticket_items"("asset_id");

-- CreateIndex
CREATE INDEX "ticket_events_organization_id_ticket_id_created_at_idx" ON "ticket_events"("organization_id", "ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_costs_organization_id_ticket_id_idx" ON "maintenance_costs"("organization_id", "ticket_id");

-- CreateIndex
CREATE INDEX "maintenance_costs_supplier_id_idx" ON "maintenance_costs"("supplier_id");

-- CreateIndex
CREATE INDEX "fault_reports_ticket_id_idx" ON "fault_reports"("ticket_id");

-- AddForeignKey
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_ticket_id_organization_id_fkey" FOREIGN KEY ("ticket_id", "organization_id") REFERENCES "maintenance_tickets"("id", "organization_id") ON DELETE SET NULL ("ticket_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_counters" ADD CONSTRAINT "ticket_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_priorities" ADD CONSTRAINT "ticket_priorities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_priority_id_organization_id_fkey" FOREIGN KEY ("priority_id", "organization_id") REFERENCES "ticket_priorities"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_created_by_organization_id_fkey" FOREIGN KEY ("created_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_assigned_to_organization_id_fkey" FOREIGN KEY ("assigned_to", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE SET NULL ("assigned_to") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_accepted_by_organization_id_fkey" FOREIGN KEY ("accepted_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE SET NULL ("accepted_by") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_items" ADD CONSTRAINT "ticket_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_items" ADD CONSTRAINT "ticket_items_ticket_id_organization_id_fkey" FOREIGN KEY ("ticket_id", "organization_id") REFERENCES "maintenance_tickets"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_items" ADD CONSTRAINT "ticket_items_asset_id_organization_id_fkey" FOREIGN KEY ("asset_id", "organization_id") REFERENCES "assets"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_items" ADD CONSTRAINT "ticket_items_category_id_organization_id_fkey" FOREIGN KEY ("category_id", "organization_id") REFERENCES "asset_categories"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_organization_id_fkey" FOREIGN KEY ("ticket_id", "organization_id") REFERENCES "maintenance_tickets"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_actor_id_organization_id_fkey" FOREIGN KEY ("actor_id", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_ticket_id_organization_id_fkey" FOREIGN KEY ("ticket_id", "organization_id") REFERENCES "maintenance_tickets"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "suppliers"("id", "organization_id") ON DELETE SET NULL ("supplier_id") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_created_by_organization_id_fkey" FOREIGN KEY ("created_by", "organization_id") REFERENCES "users"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================================
-- RÀNG BUỘC CHECK CHO PHẦN 3A
-- ============================================================================
ALTER TABLE "maintenance_costs"
  ADD CONSTRAINT "maintenance_costs_amount_chk"
  CHECK ("amount" >= 0);

ALTER TABLE "ticket_items"
  ADD CONSTRAINT "ticket_items_qty_chk"
  CHECK ("quantity" > 0 AND ("asset_id" IS NULL OR "quantity" = 1));

ALTER TABLE "sla_policies"
  ADD CONSTRAINT "sla_policies_hours_chk"
  CHECK ("target_hours" IS NULL OR "target_hours" > 0);
