"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  assignUserScope,
  createManagedUser,
  createRole,
  removeUserScope,
  setUserActive,
  updateRolePermissions,
} from "./access-service";
import {
  assignUserScopeSchema,
  createManagedUserSchema,
  createRoleSchema,
  updateRolePermissionsSchema,
} from "./schema";

export interface AccessActionState {
  ok?: boolean;
  error?: string;
}

export async function createRoleAction(
  _prev: AccessActionState,
  formData: FormData
): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = createRoleSchema.safeParse({
    code: formData.get("code"),
    name: formData.get("name"),
    description: formData.get("description") || null,
    permissionCodes: formData.getAll("permissionCodes").map(String),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu vai trò không hợp lệ." };
  }

  try {
    await createRole(user, parsed.data);
    revalidatePath("/access/roles");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể tạo vai trò." };
  }
}

export async function updateRolePermissionsAction(
  _prev: AccessActionState,
  formData: FormData
): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = updateRolePermissionsSchema.safeParse({
    roleId: formData.get("roleId"),
    name: formData.get("name"),
    description: formData.get("description") || null,
    permissionCodes: formData.getAll("permissionCodes").map(String),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật vai trò không hợp lệ." };
  }

  try {
    await updateRolePermissions(user, parsed.data);
    revalidatePath("/access/roles");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể cập nhật vai trò." };
  }
}

export async function createManagedUserAction(
  _prev: AccessActionState,
  formData: FormData
): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = createManagedUserSchema.safeParse({
    email: formData.get("email"),
    name: formData.get("name"),
    temporaryPassword: formData.get("temporaryPassword"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu người dùng không hợp lệ." };
  }

  try {
    await createManagedUser(user, parsed.data);
    revalidatePath("/access/users");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể tạo người dùng." };
  }
}

export async function toggleUserActiveAction(
  targetUserId: string,
  nextActive: boolean
): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  try {
    await setUserActive(user, targetUserId, nextActive);
    revalidatePath("/access/users");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể cập nhật trạng thái tài khoản." };
  }
}

export async function assignUserScopeAction(
  _prev: AccessActionState,
  formData: FormData
): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  const rawLocationId = formData.get("locationId");

  const parsed = assignUserScopeSchema.safeParse({
    userId: formData.get("userId"),
    roleId: formData.get("roleId"),
    locationId:
      typeof rawLocationId === "string" && rawLocationId.trim() ? rawLocationId : null,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu gán phạm vi không hợp lệ." };
  }

  try {
    await assignUserScope(user, parsed.data);
    revalidatePath("/access/users");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể gán phạm vi." };
  }
}

export async function removeUserScopeAction(scopeId: string): Promise<AccessActionState> {
  const user = await requireAuthenticatedUser();
  try {
    await removeUserScope(user, scopeId);
    revalidatePath("/access/users");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể gỡ phạm vi." };
  }
}
