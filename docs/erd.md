# Sơ đồ ERD toàn bộ hệ thống (Smart Facility AI — Hết Giai đoạn 3)

```mermaid
erDiagram
  organizations ||--o{ departments : has
  organizations ||--o{ users : has
  organizations ||--o{ roles : has
  organizations ||--o{ locations : has
  organizations ||--o{ asset_categories : has
  organizations ||--o{ assets : has
  organizations ||--o{ system_statuses : has
  organizations ||--o{ app_settings : has

  users ||--o{ sessions : owns
  users ||--o{ accounts : owns
  users ||--o{ user_scopes : assigned
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : in
  roles ||--o{ user_scopes : scoped
  locations ||--o{ user_scopes : scopes

  location_types ||--o{ locations : classifies
  room_types ||--o{ locations : classifies
  room_types ||--o{ room_templates : templates
  room_templates ||--o{ room_template_items : contains
  asset_categories ||--o{ room_template_items : specifies

  asset_categories ||--o{ assets : categorizes
  locations ||--o{ assets : holds
  locations ||--o{ asset_stocks : holds
  asset_categories ||--o{ asset_stocks : categorizes
  assets ||--o{ asset_movements : tracks

  locations ||--o{ seat_layouts : layout
  seat_layouts ||--o{ seat_positions : places
  assets ||--o| seat_positions : placed_at
  locations ||--o{ asset_groups : groups
  asset_groups ||--o{ asset_group_members : contains
  assets ||--o{ asset_group_members : member_of

  issue_types ||--o{ fault_reports : classifies
  locations ||--o{ fault_reports : reported_at
  users ||--o{ fault_reports : reports
  fault_reports ||--o{ fault_report_items : contains
  fault_reports ||--o{ fault_attachments : attaches
  assets ||--o{ fault_report_items : referenced
  asset_categories ||--o{ fault_report_items : bulk_cat

  locations ||--o{ inventory_sessions : audited_at
  inventory_sessions ||--o{ inventory_records : snapshots
  assets ||--o{ inventory_records : counted
  asset_categories ||--o{ inventory_records : counted_cat

  users ||--o{ notifications : receives

  locations ||--o{ maintenance_tickets : at
  fault_reports }o--o| maintenance_tickets : linked_to
  ticket_priorities ||--o| sla_policies : configures
  maintenance_tickets ||--o{ ticket_items : repairs
  maintenance_tickets ||--o{ ticket_events : logs
  maintenance_tickets ||--o{ maintenance_costs : incurs
  suppliers ||--o{ maintenance_costs : billed_by

  party_types ||--o{ parties : classifies
  parties ||--o{ allocation_series : schedules
  allocation_purposes ||--o{ allocation_series : for_purpose
  locations ||--o{ allocation_series : at
  allocation_series ||--o{ room_allocations : generates
  parties ||--o{ room_allocations : uses
  allocation_purposes ||--o{ room_allocations : for_purpose
  locations ||--o{ room_allocations : allocated_to
  room_requests ||--o{ room_allocations : approved_into
  room_allocations ||--o{ allocation_assets : borrows
  assets ||--o{ allocation_assets : borrowed_in

  users ||--o{ import_batches : uploads
  users ||--o{ audit_logs : performs
```
