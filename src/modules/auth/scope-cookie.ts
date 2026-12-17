import { cookies } from "next/headers";
import {
  getAccessibleLocationsForSelector,
  type AuthScopeStore,
  type AuthUserContext,
} from "./service";

export const SCOPE_COOKIE_NAME = "sf_scope_location_id";

export interface SelectedScopeResolution {
  selectedLocationId: string; // "all" hoặc id vị trí hợp lệ
  selectedLocation: {
    id: string;
    code: string;
    name: string;
    path: string;
    status: string;
    parentId: string | null;
  } | null;
  accessibleLocations: Array<{
    id: string;
    code: string;
    name: string;
    path: string;
    status: string;
    parentId: string | null;
  }>;
}

/**
 * Kiểm tra giá trị cookie phạm vi ở server (không tin cookie từ client).
 * Nếu ID trong cookie không nằm trong phạm vi được phép của người dùng, quay về "all".
 */
export function validateScopeSelection(
  rawCookieValue: string | undefined | null,
  accessibleLocations: SelectedScopeResolution["accessibleLocations"]
): SelectedScopeResolution {
  if (!rawCookieValue || rawCookieValue === "all") {
    return {
      selectedLocationId: "all",
      selectedLocation: null,
      accessibleLocations,
    };
  }

  const matched = accessibleLocations.find((loc) => loc.id === rawCookieValue);
  if (!matched) {
    return {
      selectedLocationId: "all",
      selectedLocation: null,
      accessibleLocations,
    };
  }

  return {
    selectedLocationId: matched.id,
    selectedLocation: matched,
    accessibleLocations,
  };
}

/**
 * Đọc và xác thực phạm vi đang chọn từ cookie trên server.
 */
export async function resolveSelectedScopeLocation(
  user: AuthUserContext,
  store?: AuthScopeStore
): Promise<SelectedScopeResolution> {
  const [cookieStore, accessibleLocations] = await Promise.all([
    cookies(),
    getAccessibleLocationsForSelector(user, store),
  ]);
  const raw = cookieStore.get(SCOPE_COOKIE_NAME)?.value;
  return validateScopeSelection(raw, accessibleLocations);
}
