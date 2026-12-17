"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import { rotateTokenSchema } from "./schema";
import { backfillMissingPublicTokens, rotatePublicToken } from "./service";

export interface QrActionState {
  ok?: boolean;
  message?: string;
  error?: string;
}

export async function backfillQrTokensAction(): Promise<QrActionState> {
  const user = await requireAuthenticatedUser();
  try {
    const res = await backfillMissingPublicTokens(user);
    revalidatePath("/qr");
    return {
      ok: true,
      message: `Đã cấp token mới cho ${res.updatedLocations} vị trí và ${res.updatedAssets} tài sản.`,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể cấp token QR." };
  }
}

export async function rotateQrTokenAction(
  targetType: "ASSET" | "LOCATION",
  targetId: string
): Promise<QrActionState> {
  const user = await requireAuthenticatedUser();
  const parsed = rotateTokenSchema.safeParse({ targetType, targetId });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dữ liệu thu hồi token không hợp lệ." };
  }

  try {
    await rotatePublicToken(user, parsed.data.targetType, parsed.data.targetId);
    revalidatePath("/qr");
    return { ok: true, message: "Đã thu hồi token cũ và cấp token mới." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Không thể thu hồi token." };
  }
}
