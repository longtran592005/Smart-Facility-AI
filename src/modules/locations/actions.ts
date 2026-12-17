"use server";

import { revalidatePath } from "next/cache";
import { getUserScopeFresh } from "@/modules/auth/service";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  batchCreateRooms,
  previewBatchRooms,
  type BatchRoomsPreview,
  type BatchRoomsResult,
} from "./batch-service";
import {
  batchCreateRoomsSchema,
  createLocationSchema,
  reparentLocationSchema,
  updateLocationSchema,
} from "./schema";
import {
  createLocation,
  reparentLocation,
  toggleLocationHidden,
  updateLocation,
} from "./service";

export interface LocationActionState {
  ok?: boolean;
  error?: string;
}

export async function createLocationAction(
  _prev: LocationActionState,
  formData: FormData
): Promise<LocationActionState> {
  const user = await requireAuthenticatedUser();

  const rawParentId = formData.get("parentId");
  const rawRoomTypeId = formData.get("roomTypeId");

  const parsed = createLocationSchema.safeParse({
    parentId: typeof rawParentId === "string" && rawParentId.trim() ? rawParentId : null,
    typeId: formData.get("typeId"),
    roomTypeId: typeof rawRoomTypeId === "string" && rawRoomTypeId.trim() ? rawRoomTypeId : null,
    code: formData.get("code"),
    name: formData.get("name"),
    sortOrder: formData.get("sortOrder") ?? 0,
    status: formData.get("status"),
    needsVerification: formData.get("needsVerification") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu vị trí không hợp lệ." };
  }

  try {
    await createLocation(user, parsed.data);
    revalidatePath("/locations");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể tạo vị trí." };
  }
}

export async function updateLocationAction(
  _prev: LocationActionState,
  formData: FormData
): Promise<LocationActionState> {
  const user = await requireAuthenticatedUser();
  const rawRoomTypeId = formData.get("roomTypeId");

  const parsed = updateLocationSchema.safeParse({
    id: formData.get("id"),
    roomTypeId: typeof rawRoomTypeId === "string" && rawRoomTypeId.trim() ? rawRoomTypeId : null,
    code: formData.get("code"),
    name: formData.get("name"),
    sortOrder: formData.get("sortOrder") ?? 0,
    status: formData.get("status"),
    needsVerification: formData.get("needsVerification") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật không hợp lệ." };
  }

  try {
    await updateLocation(user, parsed.data);
    await getUserScopeFresh(user);
    revalidatePath("/locations");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể cập nhật vị trí." };
  }
}

export async function toggleLocationHiddenAction(
  locationId: string,
  hide: boolean
): Promise<LocationActionState> {
  const user = await requireAuthenticatedUser();
  try {
    await toggleLocationHidden(user, locationId, hide);
    await getUserScopeFresh(user);
    revalidatePath("/locations");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể đổi trạng thái vị trí." };
  }
}

export async function reparentLocationAction(
  _prev: LocationActionState,
  formData: FormData
): Promise<LocationActionState> {
  const user = await requireAuthenticatedUser();
  const rawNewParentId = formData.get("newParentId");

  const parsed = reparentLocationSchema.safeParse({
    locationId: formData.get("locationId"),
    newParentId:
      typeof rawNewParentId === "string" && rawNewParentId.trim() ? rawNewParentId : null,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu chuyển cha không hợp lệ." };
  }

  try {
    await reparentLocation(user, parsed.data);
    await getUserScopeFresh(user);
    revalidatePath("/locations");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể chuyển vị trí." };
  }
}

export interface BatchRoomsActionState {
  preview?: BatchRoomsPreview;
  result?: BatchRoomsResult;
  error?: string;
}

export async function batchCreateRoomsAction(
  _prev: BatchRoomsActionState,
  formData: FormData
): Promise<BatchRoomsActionState> {
  const user = await requireAuthenticatedUser();
  const intent = String(formData.get("intent") ?? "preview");

  let serializedQuantities: Record<string, number> = {};
  const rawOverrides = formData.get("serializedQuantitiesJson");
  if (typeof rawOverrides === "string" && rawOverrides.trim()) {
    try {
      serializedQuantities = JSON.parse(rawOverrides) as Record<string, number>;
    } catch {
      return { error: "Số lượng tài sản định danh không hợp lệ." };
    }
  }

  const parsed = batchCreateRoomsSchema.safeParse({
    parentId: formData.get("parentId"),
    templateId: formData.get("templateId"),
    codePrefix: formData.get("codePrefix"),
    startNumber: formData.get("startNumber"),
    endNumber: formData.get("endNumber"),
    numberPadding: formData.get("numberPadding") ?? 2,
    skipExisting: formData.get("skipExisting") === "on",
    serializedQuantities,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu sinh phòng không hợp lệ." };
  }

  try {
    if (intent === "preview") {
      const preview = await previewBatchRooms(user, parsed.data);
      return { preview };
    }
    const result = await batchCreateRooms(user, parsed.data);
    revalidatePath("/locations");
    revalidatePath("/assets");
    revalidatePath("/", "layout");
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể sinh phòng hàng loạt." };
  }
}
