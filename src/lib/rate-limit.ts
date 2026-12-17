import { createHmac, randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";

export interface RateLimitConfig {
  ipLimit: number;
  ipWindowSeconds: number;
  deviceLimit: number;
  deviceWindowSeconds: number;
  targetLimit: number;
  targetWindowSeconds: number;
  retentionDays: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  ipLimit: 20,
  ipWindowSeconds: 600,
  deviceLimit: 10,
  deviceWindowSeconds: 600,
  targetLimit: 10,
  targetWindowSeconds: 600,
  retentionDays: 2,
};

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  windowStart: Date;
  resetAt: Date;
}

export interface RateLimitStore {
  incrementAndGetCount(key: string, windowStart: Date): Promise<number>;
}

const prismaRateLimitStore: RateLimitStore = {
  async incrementAndGetCount(key: string, windowStart: Date): Promise<number> {
    const id = `rl_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "rate_limits" ("id", "key", "window_start", "count", "created_at")
      VALUES (${id}, ${key}, ${windowStart}, 1, NOW())
      ON CONFLICT ("key", "window_start")
      DO UPDATE SET "count" = "rate_limits"."count" + 1
      RETURNING "count"
    `;
    return Number(rows[0]?.count ?? 1);
  },
};

/**
 * Lấy IP thực của client từ header Vercel (`x-forwarded-for` hoặc `x-real-ip`).
 * Theo tài liệu Vercel, `x-forwarded-for` có thể chứa nhiều IP cách nhau dấu phẩy -> lấy phần tử đầu tiên.
 */
export function getClientIpFromHeaders(headersList: {
  get(name: string): string | null;
}): string {
  const forwardedFor = headersList.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headersList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

function getRateLimitSalt(): string {
  return process.env.RATE_LIMIT_SALT?.trim() || "dev-rate-limit-salt-change-in-prod";
}

/**
 * Băm IP có muối (HMAC-SHA256) để không lưu IP thô trong database.
 */
export function hashWithSalt(prefix: string, rawValue: string): string {
  const digest = createHmac("sha256", getRateLimitSalt())
    .update(`${prefix}:${rawValue}`)
    .digest("hex")
    .slice(0, 32);
  return `${prefix}:${digest}`;
}

export async function getRateLimitConfig(organizationId: string): Promise<RateLimitConfig> {
  const setting = await prisma.appSetting.findUnique({
    where: {
      organizationId_key: { organizationId, key: "rate_limit_config" },
    },
    select: { value: true },
  });

  if (!setting || typeof setting.value !== "object" || Array.isArray(setting.value)) {
    return DEFAULT_RATE_LIMIT_CONFIG;
  }

  const val = setting.value as Record<string, unknown>;
  return {
    ipLimit: typeof val.ipLimit === "number" ? val.ipLimit : DEFAULT_RATE_LIMIT_CONFIG.ipLimit,
    ipWindowSeconds:
      typeof val.ipWindowSeconds === "number"
        ? val.ipWindowSeconds
        : DEFAULT_RATE_LIMIT_CONFIG.ipWindowSeconds,
    deviceLimit:
      typeof val.deviceLimit === "number"
        ? val.deviceLimit
        : DEFAULT_RATE_LIMIT_CONFIG.deviceLimit,
    deviceWindowSeconds:
      typeof val.deviceWindowSeconds === "number"
        ? val.deviceWindowSeconds
        : DEFAULT_RATE_LIMIT_CONFIG.deviceWindowSeconds,
    targetLimit:
      typeof val.targetLimit === "number"
        ? val.targetLimit
        : DEFAULT_RATE_LIMIT_CONFIG.targetLimit,
    targetWindowSeconds:
      typeof val.targetWindowSeconds === "number"
        ? val.targetWindowSeconds
        : DEFAULT_RATE_LIMIT_CONFIG.targetWindowSeconds,
    retentionDays:
      typeof val.retentionDays === "number"
        ? val.retentionDays
        : DEFAULT_RATE_LIMIT_CONFIG.retentionDays,
  };
}

/**
 * Kiểm tra và tăng bộ đếm rate limit nguyên tử bằng một câu
 * INSERT ... ON CONFLICT ("key", "window_start") DO UPDATE SET count = count + 1 RETURNING count.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  store: RateLimitStore = prismaRateLimitStore,
  nowMs: number = Date.now()
): Promise<RateLimitResult> {
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(windowStartMs);
  const resetAt = new Date(windowStartMs + windowMs);

  const count = await store.incrementAndGetCount(key, windowStart);

  return {
    allowed: count <= limit,
    count,
    limit,
    remaining: Math.max(0, limit - count),
    windowStart,
    resetAt,
  };
}
