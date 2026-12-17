"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { assetCategoryInputSchema } from "./schema";
import { upsertAssetCategory } from "./service";

export interface AssetCategoryActionState {
  ok?: boolean;
  error?: string;
}

export async function saveAssetCategoryAction(
  _prev: AssetCategoryActionState,
  formData: FormData
): Promise<AssetCategoryActionState> {
  const user = await requireAuthenticatedUser();

  let parsedSchema: unknown = [];
  const rawSchema = formData.get("attributeSchemaJson");
  if (typeof rawSchema === "string" && rawSchema.trim()) {
    try {
      parsedSchema = JSON.parse(rawSchema);
    } catch {
      return { error: "Cấu trúc thuộc tính động không hợp lệ." };
    }
  }

  const parsed = assetCategoryInputSchema.safeParse({
    id: formData.get("id") || undefined,
    code: formData.get("code"),
    name: formData.get("name"),
    trackingMode: formData.get("trackingMode"),
    codePattern: formData.get("codePattern") || null,
    attributeSchema: parsedSchema,
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu loại tài sản không hợp lệ." };
  }

  try {
    await upsertAssetCategory(user, parsed.data);
    revalidatePath("/catalog/asset-categories");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể lưu loại tài sản." };
  }
}
