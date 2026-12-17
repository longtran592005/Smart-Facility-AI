"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedUser } from "@/modules/auth/session";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./service";

export async function listNotificationsAction(page = 1) {
  const user = await requireAuthenticatedUser();
  const data = await listUserNotifications(user, { page, pageSize: 15 });
  return {
    unreadCount: data.unreadCount,
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
    items: data.items.map((n) => ({
      id: n.id,
      type: n.type,
      payload: n.payload as Record<string, unknown>,
      count: n.count,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      updatedAt: n.updatedAt.toISOString(),
    })),
  };
}

export async function markNotificationReadAction(notificationId: string) {
  const user = await requireAuthenticatedUser();
  await markNotificationRead(user, notificationId);
  revalidatePath("/");
  return { ok: true };
}

export async function markAllNotificationsReadAction() {
  const user = await requireAuthenticatedUser();
  await markAllNotificationsRead(user);
  revalidatePath("/");
  return { ok: true };
}
