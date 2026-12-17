"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  addTicketComment,
  addTicketCost,
  assignMaintenanceTicket,
  createMaintenanceTicket,
  TicketServiceError,
  transitionTicketStatus,
  updateSlaPolicy,
  upsertSupplier,
} from "./service";
import type {
  AddTicketCommentInput,
  AddTicketCostInput,
  AssignTicketInput,
  CreateTicketInput,
  TransitionTicketStatusInput,
  UpdateSlaPolicyInput,
  UpsertSupplierInput,
} from "./schema";

function formatError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? "Dữ liệu phiếu sửa chữa không hợp lệ.";
  }
  if (error instanceof TicketServiceError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Có lỗi xảy ra khi xử lý phiếu sửa chữa.";
}

export async function createTicketAction(input: CreateTicketInput) {
  try {
    const user = await requireAuthenticatedUser();
    const ticket = await createMaintenanceTicket(user, input);
    revalidatePath("/tickets");
    revalidatePath("/faults");
    return { ok: true as const, ticketId: ticket.id, code: ticket.code };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function assignTicketAction(input: AssignTicketInput) {
  try {
    const user = await requireAuthenticatedUser();
    await assignMaintenanceTicket(user, input);
    revalidatePath(`/tickets/${input.ticketId}`);
    revalidatePath("/tickets");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function transitionTicketStatusAction(
  input: TransitionTicketStatusInput
) {
  try {
    const user = await requireAuthenticatedUser();
    await transitionTicketStatus(user, input);
    revalidatePath(`/tickets/${input.ticketId}`);
    revalidatePath("/tickets");
    revalidatePath("/assets");
    revalidatePath("/faults");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function addTicketCommentAction(input: AddTicketCommentInput) {
  try {
    const user = await requireAuthenticatedUser();
    await addTicketComment(user, input);
    revalidatePath(`/tickets/${input.ticketId}`);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function addTicketCostAction(input: AddTicketCostInput) {
  try {
    const user = await requireAuthenticatedUser();
    await addTicketCost(user, input);
    revalidatePath(`/tickets/${input.ticketId}`);
    revalidatePath("/tickets");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function upsertSupplierAction(input: UpsertSupplierInput) {
  try {
    const user = await requireAuthenticatedUser();
    await upsertSupplier(user, input);
    revalidatePath("/catalog/suppliers");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}

export async function updateSlaPolicyAction(input: UpdateSlaPolicyInput) {
  try {
    const user = await requireAuthenticatedUser();
    await updateSlaPolicy(user, input);
    revalidatePath("/catalog/suppliers");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: formatError(error) };
  }
}
