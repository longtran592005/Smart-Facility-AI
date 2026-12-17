"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  applyInventorySession,
  cancelInventorySession,
  createInventorySession,
  InventoryServiceError,
  saveInventoryDraft,
  submitInventorySession,
} from "./service";
import type {
  CreateInventorySessionInput,
  SaveInventoryDraftInput,
} from "./schema";

function formatError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? "Dữ liệu kiểm kê không hợp lệ.";
  }
  if (error instanceof InventoryServiceError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Có lỗi xảy ra khi xử lý kiểm kê.";
}

export async function createInventorySessionAction(
  input: CreateInventorySessionInput
) {
  try {
    const user = await requireAuthenticatedUser();
    const session = await createInventorySession(user, input);
    revalidatePath("/inventory");
    return { ok: true as const, sessionId: session.id };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function saveInventoryDraftAction(
  input: SaveInventoryDraftInput
) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await saveInventoryDraft(user, input);
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function submitInventorySessionAction(sessionId: string) {
  try {
    const user = await requireAuthenticatedUser();
    await submitInventorySession(user, { sessionId });
    revalidatePath(`/inventory/${sessionId}`);
    revalidatePath("/inventory");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function applyInventorySessionAction(sessionId: string) {
  try {
    const user = await requireAuthenticatedUser();
    await applyInventorySession(user, { sessionId });
    revalidatePath(`/inventory/${sessionId}`);
    revalidatePath("/inventory");
    revalidatePath("/assets");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function cancelInventorySessionAction(sessionId: string) {
  try {
    const user = await requireAuthenticatedUser();
    await cancelInventorySession(user, { sessionId });
    revalidatePath(`/inventory/${sessionId}`);
    revalidatePath("/inventory");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}
