/**
 * Hằng số dùng chung cho cột `entity_type` trong bảng `system_statuses` và `audit_logs`.
 * Mọi service, seed và test phải dùng hằng số này thay vì viết chuỗi rời rạc.
 */
export const ENTITY_TYPE = {
  LOCATION: "LOCATION",
  ASSET: "ASSET",
} as const;

export type EntityType = (typeof ENTITY_TYPE)[keyof typeof ENTITY_TYPE];
