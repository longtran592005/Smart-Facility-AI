"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { ZodError } from "zod";
import { hashWithSalt } from "@/lib/rate-limit";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  MaintenanceServiceError,
  manageFaultReport,
  resolveFaultGroup,
  submitFaultReport,
  updateRoomThreshold,
  updateSeatLayout,
} from "./service";
import type {
  ResolveFaultGroupInput,
  SubmitFaultReportInput,
  UpdateFaultStatusInput,
  UpdateRoomThresholdInput,
  UpdateSeatLayoutInput,
} from "./schema";

function formatActionError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? "Dữ liệu không hợp lệ.";
  }
  if (error instanceof MaintenanceServiceError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Có lỗi xảy ra khi xử lý yêu cầu.";
}

export async function submitSeatFaultReportAction(
  input: SubmitFaultReportInput
) {
  try {
    const [user, headersList, cookieStore] = await Promise.all([
      requireAuthenticatedUser(),
      headers(),
      cookies(),
    ]);
    const rawDeviceId =
      cookieStore.get("sf_device_id")?.value ?? crypto.randomUUID();
    const deviceHash = hashWithSalt("dev", rawDeviceId);

    const result = await submitFaultReport(input, {
      user,
      deviceHash,
      headersList,
    });

    revalidatePath(`/rooms/${input.locationId}/seats`);
    revalidatePath("/faults");
    revalidatePath("/assets");
    return { ok: true as const, data: result };
  } catch (error) {
    return { ok: false as const, error: formatActionError(error) };
  }
}

export async function manageFaultReportAction(input: UpdateFaultStatusInput) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await manageFaultReport(user, input);
    revalidatePath("/faults");
    revalidatePath("/assets");
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatActionError(error) };
  }
}

export async function resolveFaultGroupAction(input: ResolveFaultGroupInput) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await resolveFaultGroup(user, input);
    revalidatePath("/faults");
    revalidatePath("/assets");
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatActionError(error) };
  }
}

export async function updateSeatLayoutAction(input: UpdateSeatLayoutInput) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await updateSeatLayout(user, input);
    revalidatePath(`/rooms/${input.locationId}/seats`);
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatActionError(error) };
  }
}

export async function updateRoomThresholdAction(
  input: UpdateRoomThresholdInput
) {
  try {
    const user = await requireAuthenticatedUser();
    const data = await updateRoomThreshold(user, input);
    revalidatePath(`/rooms/${input.locationId}/seats`);
    return { ok: true as const, data };
  } catch (error) {
    return { ok: false as const, error: formatActionError(error) };
  }
}
