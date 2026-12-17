"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  batchCreateAssets,
  previewBatchAssets,
  type BatchAssetsPreview,
  type BatchAssetsResult,
} from "./batch-service";
import { assetCategoryInputSchema, batchCreateAssetsSchema } from "./schema";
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
    shortCode: formData.get("shortCode") || null,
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

export interface BatchAssetsActionState {
  preview?: BatchAssetsPreview;
  result?: BatchAssetsResult;
  error?: string;
}

export async function batchCreateAssetsAction(
  _prev: BatchAssetsActionState,
  formData: FormData
): Promise<BatchAssetsActionState> {
  const user = await requireAuthenticatedUser();
  const intent = String(formData.get("intent") ?? "preview");

  const parsed = batchCreateAssetsSchema.safeParse({
    locationId: formData.get("locationId"),
    categoryId: formData.get("categoryId"),
    codePrefix: formData.get("codePrefix"),
    startNumber: formData.get("startNumber"),
    endNumber: formData.get("endNumber"),
    numberPadding: formData.get("numberPadding") ?? 1,
    namePrefix: formData.get("namePrefix"),
    status: formData.get("status"),
    notes: formData.get("notes") || null,
    skipExisting: formData.get("skipExisting") === "on",
    attributesJson: {},
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu sinh dải tài sản không hợp lệ." };
  }

  try {
    if (intent === "preview") {
      const preview = await previewBatchAssets(user, parsed.data);
      return { preview };
    }
    const result = await batchCreateAssets(user, parsed.data);
    revalidatePath("/assets");
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể sinh dải tài sản." };
  }
}
