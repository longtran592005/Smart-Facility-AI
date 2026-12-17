import { del } from "@vercel/blob";
import { FAULT_STATUS, FAULT_TRUST } from "@/lib/constants";
import { prisma } from "@/lib/db";

export interface CleanupConfig {
  rateLimitRetentionDays: number;
  unusedBlobRetentionDays: number;
  closedAttachmentRetentionDays: number;
  rejectedAnonAttachmentRetentionDays: number;
  readNotificationRetentionDays: number;
}

export const DEFAULT_CLEANUP_CONFIG: CleanupConfig = {
  rateLimitRetentionDays: 2,
  unusedBlobRetentionDays: 1,
  closedAttachmentRetentionDays: 90,
  rejectedAnonAttachmentRetentionDays: 7,
  readNotificationRetentionDays: 60,
};

export interface CleanupSummary {
  deletedRateLimits: number;
  deletedUnusedBlobs: number;
  deletedClosedAttachments: number;
  deletedRejectedAnonAttachments: number;
  deletedReadNotifications: number;
}

/**
 * Job dọn dẹp dữ liệu tạm theo lô (idempotent, giới hạn thời gian chạy).
 */
export async function runDailyCleanup(
  now = new Date(),
  batchLimit = 200
): Promise<CleanupSummary> {
  const summary: CleanupSummary = {
    deletedRateLimits: 0,
    deletedUnusedBlobs: 0,
    deletedClosedAttachments: 0,
    deletedRejectedAnonAttachments: 0,
    deletedReadNotifications: 0,
  };

  // 1. Lấy cấu hình lưu giữ từ app_settings (nếu có)
  const retentionRow = await prisma.appSetting.findFirst({
    where: { key: "retention_config" },
    select: { value: true },
  });
  const rlRow = await prisma.appSetting.findFirst({
    where: { key: "rate_limit_config" },
    select: { value: true },
  });
  const retVal = (retentionRow?.value ?? {}) as Partial<CleanupConfig>;
  const rlVal = (rlRow?.value ?? {}) as { retentionDays?: number };

  const cfg: CleanupConfig = {
    rateLimitRetentionDays:
      typeof rlVal.retentionDays === "number" && rlVal.retentionDays >= 1
        ? rlVal.retentionDays
        : DEFAULT_CLEANUP_CONFIG.rateLimitRetentionDays,
    unusedBlobRetentionDays:
      typeof retVal.unusedBlobRetentionDays === "number" &&
      retVal.unusedBlobRetentionDays >= 1
        ? retVal.unusedBlobRetentionDays
        : DEFAULT_CLEANUP_CONFIG.unusedBlobRetentionDays,
    closedAttachmentRetentionDays:
      typeof retVal.closedAttachmentRetentionDays === "number" &&
      retVal.closedAttachmentRetentionDays >= 1
        ? retVal.closedAttachmentRetentionDays
        : DEFAULT_CLEANUP_CONFIG.closedAttachmentRetentionDays,
    rejectedAnonAttachmentRetentionDays:
      typeof retVal.rejectedAnonAttachmentRetentionDays === "number" &&
      retVal.rejectedAnonAttachmentRetentionDays >= 1
        ? retVal.rejectedAnonAttachmentRetentionDays
        : DEFAULT_CLEANUP_CONFIG.rejectedAnonAttachmentRetentionDays,
    readNotificationRetentionDays:
      typeof retVal.readNotificationRetentionDays === "number" &&
      retVal.readNotificationRetentionDays >= 1
        ? retVal.readNotificationRetentionDays
        : DEFAULT_CLEANUP_CONFIG.readNotificationRetentionDays,
  };

  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  // 2. Xóa rate_limits cũ hơn N ngày
  const rlDel = await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: daysAgo(cfg.rateLimitRetentionDays) } },
  });
  summary.deletedRateLimits = rlDel.count;

  // 3. Xóa blob_uploads chưa dùng > 1 ngày (xóa cả file trên Vercel Blob nếu có token)
  const unusedBlobs = await prisma.blobUpload.findMany({
    where: {
      usedAt: null,
      createdAt: { lt: daysAgo(cfg.unusedBlobRetentionDays) },
    },
    take: batchLimit,
    select: { id: true, blobUrl: true },
  });
  if (unusedBlobs.length > 0) {
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      await Promise.allSettled(unusedBlobs.map((b) => del(b.blobUrl)));
    }
    const delRes = await prisma.blobUpload.deleteMany({
      where: { id: { in: unusedBlobs.map((b) => b.id) } },
    });
    summary.deletedUnusedBlobs = delRes.count;
  }

  // 4. Xóa fault_attachments của báo cáo đã đóng > N ngày (mặc định 90)
  const closedAtts = await prisma.faultAttachment.findMany({
    where: {
      report: {
        closedAt: { lt: daysAgo(cfg.closedAttachmentRetentionDays) },
      },
    },
    take: batchLimit,
    select: { id: true, blobUrl: true },
  });
  if (closedAtts.length > 0) {
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      await Promise.allSettled(closedAtts.map((a) => del(a.blobUrl)));
    }
    const delRes = await prisma.faultAttachment.deleteMany({
      where: { id: { in: closedAtts.map((a) => a.id) } },
    });
    summary.deletedClosedAttachments = delRes.count;
  }

  // 5. Xóa fault_attachments của báo cáo ẩn danh bị bác bỏ > 7 ngày
  const rejectedAnonAtts = await prisma.faultAttachment.findMany({
    where: {
      report: {
        reporterUserId: null,
        status: FAULT_STATUS.REJECTED,
        trust: FAULT_TRUST.REJECTED,
        closedAt: { lt: daysAgo(cfg.rejectedAnonAttachmentRetentionDays) },
      },
    },
    take: batchLimit,
    select: { id: true, blobUrl: true },
  });
  if (rejectedAnonAtts.length > 0) {
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      await Promise.allSettled(rejectedAnonAtts.map((a) => del(a.blobUrl)));
    }
    const delRes = await prisma.faultAttachment.deleteMany({
      where: { id: { in: rejectedAnonAtts.map((a) => a.id) } },
    });
    summary.deletedRejectedAnonAttachments = delRes.count;
  }

  // 6. Xóa notifications đã đọc > 60 ngày
  const notifDel = await prisma.notification.deleteMany({
    where: {
      readAt: { not: null, lt: daysAgo(cfg.readNotificationRetentionDays) },
    },
  });
  summary.deletedReadNotifications = notifDel.count;

  console.info("[cron/cleanup]", summary);
  return summary;
}
