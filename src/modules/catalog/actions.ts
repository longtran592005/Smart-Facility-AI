"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  locationTypeInputSchema,
  roomTypeInputSchema,
  systemStatusInputSchema,
} from "./schema";
import { upsertLocationType, upsertRoomType, upsertSystemStatus } from "./service";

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
