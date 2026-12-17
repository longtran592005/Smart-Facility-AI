"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  locationTypeInputSchema,
  roomTemplateInputSchema,
  roomTypeInputSchema,
  systemStatusInputSchema,
} from "./schema";
import {
  upsertLocationType,
  upsertRoomTemplate,
  upsertRoomType,
  upsertSystemStatus,
} from "./service";

export interface CatalogActionState {
  ok?: boolean;
  error?: string;
}

export async function saveRoomTypeAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = roomTypeInputSchema.safeParse({
    id: formData.get("id") || undefined,
    code: formData.get("code"),
    name: formData.get("name"),
    description: formData.get("description") || null,
    defaultCapacity: formData.get("defaultCapacity"),
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu loại phòng không hợp lệ." };
  }

  try {
    await upsertRoomType(user, parsed.data);
    revalidatePath("/catalog");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể lưu loại phòng." };
  }
}

export async function saveLocationTypeAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = locationTypeInputSchema.safeParse({
    id: formData.get("id") || undefined,
    code: formData.get("code"),
    name: formData.get("name"),
    levelOrder: formData.get("levelOrder"),
    canBeRoot: formData.get("canBeRoot") === "on",
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu loại vị trí không hợp lệ." };
  }

  try {
    await upsertLocationType(user, parsed.data);
    revalidatePath("/catalog");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể lưu loại vị trí." };
  }
}

export async function saveSystemStatusAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = systemStatusInputSchema.safeParse({
    id: formData.get("id") || undefined,
    entityType: formData.get("entityType"),
    code: formData.get("code"),
    name: formData.get("name"),
    color: formData.get("color"),
    sortOrder: formData.get("sortOrder") ?? 0,
    isDefault: formData.get("isDefault") === "on",
    hidesFromScope: formData.get("hidesFromScope") === "on",
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu trạng thái không hợp lệ." };
  }

  try {
    await upsertSystemStatus(user, parsed.data);
    revalidatePath("/catalog");
    revalidatePath("/locations");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể lưu trạng thái." };
  }
}

export async function saveRoomTemplateAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const user = await requireAuthenticatedUser();
  let itemsRaw: unknown = [];
  const rawItemsJson = formData.get("itemsJson");
  if (typeof rawItemsJson === "string" && rawItemsJson.trim()) {
    try {
      itemsRaw = JSON.parse(rawItemsJson);
    } catch {
      return { error: "Danh sách tài sản trong mẫu phòng không hợp lệ." };
    }
  }

  const parsed = roomTemplateInputSchema.safeParse({
    id: formData.get("id") || undefined,
    roomTypeId: formData.get("roomTypeId"),
    code: formData.get("code"),
    name: formData.get("name"),
    description: formData.get("description") || null,
    isActive: formData.get("isActive") === "on",
    items: itemsRaw,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu mẫu phòng không hợp lệ." };
  }

  try {
    await upsertRoomTemplate(user, parsed.data);
    revalidatePath("/catalog/room-templates");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể lưu mẫu phòng." };
  }
}
