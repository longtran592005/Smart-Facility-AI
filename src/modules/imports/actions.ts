"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { applyImportBatch, ImportServiceError } from "./service";
import type { ApplyImportBatchInput } from "./schema";

export async function applyImportBatchAction(input: ApplyImportBatchInput) {
  try {
    const user = await requireAuthenticatedUser();
    const res = await applyImportBatch(user, input);
    revalidatePath("/imports");
    revalidatePath("/allocations");
    revalidatePath("/assets");
    return { ok: true as const, data: res };
  } catch (error) {
    const msg =
      error instanceof ZodError
        ? error.issues[0]?.message ?? "Dữ liệu không hợp lệ."
        : error instanceof ImportServiceError
        ? error.message
        : error instanceof Error
        ? error.message
        : "Không thể áp dụng lô import.";
    return { ok: false as const, error: msg };
  }
}
