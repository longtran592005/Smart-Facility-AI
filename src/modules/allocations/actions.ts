"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  AllocationServiceError,
  cancelAllocationOrSeries,
  createAllocationOrSeries,
  createRoomRequest,
  decideRoomRequest,
  returnBorrowedAsset,
  suggestRooms,
  updateRoomCapacity,
  upsertAllocationPurpose,
  upsertClassPeriod,
  upsertParty,
} from "./service";
import type {
  CreateAllocationInput,
  CreateRoomRequestInput,
  DecideRoomRequestInput,
  ReturnBorrowedAssetInput,
  SuggestRoomsCriteria,
  UpdateRoomCapacityInput,
  UpsertAllocationPurposeInput,
  UpsertClassPeriodInput,
  UpsertPartyInput,
} from "./schema";

function formatError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? "Dữ liệu phân phòng không hợp lệ.";
  }
  if (error instanceof AllocationServiceError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Có lỗi xảy ra khi xử lý phân phòng.";
}

export async function createAllocationAction(input: CreateAllocationInput) {
  try {
    const user = await requireAuthenticatedUser();
    const res = await createAllocationOrSeries(user, input);
    if (!input.previewOnly) {
      revalidatePath("/allocations");
    }
    return { ok: true as const, data: res };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function cancelAllocationAction(input: {
  allocationId?: string;
  seriesId?: string;
}) {
  try {
    const user = await requireAuthenticatedUser();
    const res = await cancelAllocationOrSeries(user, input);
    revalidatePath("/allocations");
    return { ok: true as const, data: res };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function suggestRoomsAction(criteria: SuggestRoomsCriteria) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await suggestRooms(user, criteria);
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function createRoomRequestAction(input: CreateRoomRequestInput) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await createRoomRequest(user, input);
    revalidatePath("/allocations/requests");
    return { ok: true as const, requestId: data.id };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function decideRoomRequestAction(input: DecideRoomRequestInput) {
  try {
    const user = await requireAuthenticatedUser();
    await decideRoomRequest(user, input);
    revalidatePath("/allocations/requests");
    revalidatePath("/allocations");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function returnBorrowedAssetAction(
  input: ReturnBorrowedAssetInput
) {
  try {
    const user = await requireAuthenticatedUser();
    await returnBorrowedAsset(user, input);
    revalidatePath("/allocations");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function upsertPartyAction(input: UpsertPartyInput) {
  try {
    const user = await requireAuthenticatedUser();
    await upsertParty(user, input);
    revalidatePath("/catalog/parties");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function upsertClassPeriodAction(input: UpsertClassPeriodInput) {
  try {
    const user = await requireAuthenticatedUser();
    await upsertClassPeriod(user, input);
    revalidatePath("/catalog/class-periods");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function upsertAllocationPurposeAction(
  input: UpsertAllocationPurposeInput
) {
  try {
    const user = await requireAuthenticatedUser();
    await upsertAllocationPurpose(user, input);
    revalidatePath("/catalog/purposes");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function updateRoomCapacityAction(input: UpdateRoomCapacityInput) {
  try {
    const user = await requireAuthenticatedUser();
    await updateRoomCapacity(user, input);
    revalidatePath(`/rooms/${input.locationId}/seats`);
    revalidatePath("/allocations");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}
