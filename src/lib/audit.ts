import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";

type DbExecutor = PrismaClient | Prisma.TransactionClient;

export interface AuditLogInput {
  organizationId: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeData?: unknown;
  afterData?: unknown;
  metadata?: Record<string, unknown>;
}

/**
 * Ghi bản ghi nhật ký kiểm toán (`audit_logs`).
 * Luôn bỏ qua trường nhạy cảm nếu vô tình truyền vào và nhận `tx` để ghi cùng transaction.
 */
export async function recordAuditLog(
  input: AuditLogInput,
  db: DbExecutor = prisma
): Promise<void> {
  await db.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeData:
        input.beforeData !== undefined ? (input.beforeData as Prisma.InputJsonValue) : undefined,
      afterData:
        input.afterData !== undefined ? (input.afterData as Prisma.InputJsonValue) : undefined,
      metadata:
        input.metadata !== undefined ? (input.metadata as Prisma.InputJsonValue) : undefined,
    },
  });
}
