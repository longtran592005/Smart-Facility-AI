import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { can, type AuthUserContext } from "@/modules/auth/service";

type DbExecutor = Prisma.TransactionClient | typeof prisma;

export interface NotificationPayload {
  locationId?: string;
  locationCode?: string;
  reportId?: string;
  sessionId?: string;
  ticketId?: string;
  ticketCode?: string;
  ticketStatus?: string;
  requestId?: string;
  availableCount?: number;
  assetCount?: number;
  [key: string]: unknown;
}

/**
 * Tìm danh sách userId đang hoạt động trong tổ chức có quyền `permissionCode`
 * trên phạm vi bao phủ `locationPath` (locationId IS NULL hoặc locationPath bắt đầu bằng scope.location.path).
 */
export async function findScopedRecipientsForLocation(
  db: DbExecutor,
  organizationId: string,
  locationPath: string,
  permissionCode: string
): Promise<string[]> {
  const scopes = await db.userScope.findMany({
    where: {
      organizationId,
      user: { isActive: true },
      role: {
        rolePermissions: {
          some: { permission: { code: permissionCode } },
        },
      },
    },
    select: {
      userId: true,
      location: { select: { path: true } },
    },
  });

  const userIds = new Set<string>();
  for (const s of scopes) {
    if (!s.location) {
      userIds.add(s.userId);
    } else if (locationPath.startsWith(s.location.path)) {
      userIds.add(s.userId);
    }
  }
  return Array.from(userIds);
}

/**
 * Tạo hoặc gộp thông báo chưa đọc theo `(organization_id, user_id, dedupe_key)`.
 * Dùng một câu INSERT ... ON CONFLICT WHERE read_at IS NULL để gộp nguyên tử.
 */
export async function createOrMergeNotification(
  db: DbExecutor,
  params: {
    organizationId: string;
    userIds: string[];
    type: string;
    dedupeKey: string;
    payload: NotificationPayload;
  }
): Promise<number> {
  const uniqueUsers = Array.from(new Set(params.userIds));
  if (uniqueUsers.length === 0) return 0;

  const payloadJson = JSON.stringify(params.payload);
  let affected = 0;

  for (const userId of uniqueUsers) {
    const id = `notif_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    await db.$executeRaw`
      INSERT INTO "notifications" (
        "id", "organization_id", "user_id", "type", "payload", "dedupe_key", "count", "created_at", "updated_at"
      )
      VALUES (
        ${id}, ${params.organizationId}, ${userId}, ${params.type}, ${payloadJson}::jsonb, ${params.dedupeKey}, 1, NOW(), NOW()
      )
      ON CONFLICT ("organization_id", "user_id", "dedupe_key")
      WHERE "read_at" IS NULL
      DO UPDATE SET
        "count" = "notifications"."count" + 1,
        "payload" = EXCLUDED."payload",
        "updated_at" = NOW()
    `;
    affected += 1;
  }

  return affected;
}

export async function notifyUsersInLocationScope(
  db: DbExecutor,
  params: {
    organizationId: string;
    locationPath: string;
    permissionCode: string;
    type: string;
    dedupeKey: string;
    payload: NotificationPayload;
    excludeUserId?: string | null;
  }
): Promise<number> {
  const recipients = await findScopedRecipientsForLocation(
    db,
    params.organizationId,
    params.locationPath,
    params.permissionCode
  );
  const filtered = params.excludeUserId
    ? recipients.filter((id) => id !== params.excludeUserId)
    : recipients;

  return createOrMergeNotification(db, {
    organizationId: params.organizationId,
    userIds: filtered,
    type: params.type,
    dedupeKey: params.dedupeKey,
    payload: params.payload,
  });
}

export async function listUserNotifications(
  user: AuthUserContext,
  options: { page?: number; pageSize?: number } = {}
) {
  const allowed = await can(user, "notification.read", null);
  if (!allowed) {
    return { items: [], unreadCount: 0, total: 0, page: 1, pageSize: 20 };
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));

  const [items, unreadCount, total] = await Promise.all([
    prisma.notification.findMany({
      where: { organizationId: user.organizationId, userId: user.id },
      orderBy: [{ readAt: "asc" }, { updatedAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.notification.count({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        readAt: null,
      },
    }),
    prisma.notification.count({
      where: { organizationId: user.organizationId, userId: user.id },
    }),
  ]);

  return { items, unreadCount, total, page, pageSize };
}

export async function markNotificationRead(
  user: AuthUserContext,
  notificationId: string
) {
  const allowed = await can(user, "notification.read", null);
  if (!allowed) return 0;
  const res = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      organizationId: user.organizationId,
      userId: user.id,
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  return res.count;
}

export async function markAllNotificationsRead(user: AuthUserContext) {
  const allowed = await can(user, "notification.read", null);
  if (!allowed) return 0;
  const res = await prisma.notification.updateMany({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  return res.count;
}
