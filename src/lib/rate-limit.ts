import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "@/lib/db";

export interface RateLimitConfig {
  ipLimit: number;
  ipWindowSeconds: number;
  ipHourlyLimit: number;
  ipHourlyWindowSeconds: number;
  deviceLimit: number;
  deviceWindowSeconds: number;
  targetLimit: number;
  targetWindowSeconds: number;
  globalFaultReportLimit: number;
  globalFaultReportWindowSeconds: number;
  qrViewLimit: number;
  qrViewWindowSeconds: number;
  retentionDays: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  ipLimit: 20,
  ipWindowSeconds: 600,
  ipHourlyLimit: 60,
  ipHourlyWindowSeconds: 3600,
  deviceLimit: 10,
  deviceWindowSeconds: 600,
  targetLimit: 10,
  targetWindowSeconds: 600,
  globalFaultReportLimit: 300,
  globalFaultReportWindowSeconds: 600,
  qrViewLimit: 60,
  qrViewWindowSeconds: 60,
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
  incrementAndGetCount(key: string, windowStart: Date, cap: number): Promise<number>;
}

const prismaRateLimitStore: RateLimitStore = {
  async incrementAndGetCount(key: string, windowStart: Date, cap: number): Promise<number> {
    const id = `rl_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    // Đặt trần tăng (cap = limit + 1) và điều kiện WHERE count < cap để dừng ghi DB khi bị spam liên tiếp
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "rate_limits" ("id", "key", "window_start", "count", "created_at")
      VALUES (${id}, ${key}, ${windowStart}, 1, NOW())
      ON CONFLICT ("key", "window_start")
      DO UPDATE SET "count" = LEAST("rate_limits"."count" + 1, ${cap})
      WHERE "rate_limits"."count" < ${cap}
      RETURNING "count"
    `;
    // Nếu không có dòng nào trả về nghĩa là count đã chạm trần cap (>= limit + 1) từ trước -> không ghi thêm và từ chối ngay
    return rows.length > 0 ? Number(rows[0].count) : cap;
  },
};

/**
 * Lấy IP thực của client từ header do nền tảng Vercel đặt (`x-vercel-forwarded-for`, `x-real-ip`).
 * Không tin `x-forwarded-for` để tránh giả mạo từ client.
 * Nếu không có IP hợp lệ, trả về chuỗi rỗng để caller dùng khóa dự phòng chặt hơn.
 */
export function getTrustedClientIp(headersList: {
  get(name: string): string | null;
}): { ip: string | null; isFallback: boolean } {
  const vercelForwarded = headersList.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const candidate = vercelForwarded.split(",")[0]?.trim() ?? "";
    if (isIP(candidate) !== 0) {
      return { ip: candidate, isFallback: false };
    }
  }

  const realIp = headersList.get("x-real-ip")?.trim() ?? "";
  if (isIP(realIp) !== 0) {
    return { ip: realIp, isFallback: false };
  }

  return { ip: null, isFallback: true };
}

export function getRateLimitSalt(): string {
  const salt = process.env.RATE_LIMIT_SALT?.trim();
  if (!salt) {
    throw new Error("Thiếu biến môi trường RATE_LIMIT_SALT để băm khóa rate limit.");
  }
  return salt;
}

/**
 * Tạo khóa rate limit từ IP tin cậy (đã băm có muối).
 * Khi không lấy được IP hợp lệ, dùng khóa dự phòng cố định `"ip:no-trusted-ip"` để áp dụng giới hạn chặt hơn.
 */
export function buildIpRateLimitKey(headersList: {
  get(name: string): string | null;
}): { key: string; isFallback: boolean } {
  const { ip } = getTrustedClientIp(headersList);
  if (!ip) {
    return { key: "ip:no-trusted-ip", isFallback: true };
  }
  return { key: hashWithSalt("ip", ip), isFallback: false };
}

/**
 * Băm giá trị nhạy cảm (IP, deviceId) có muối HMAC-SHA256 để không lưu giá trị thô trong DB.
 */
export function hashWithSalt(prefix: string, rawValue: string): string {
  const digest = createHmac("sha256", getRateLimitSalt())
    .update(`${prefix}:${rawValue}`)
    .digest("hex")
    .slice(0, 32);
  return `${prefix}:${digest}`;
}

function readNum(val: Record<string, unknown>, key: keyof RateLimitConfig): number {
  const raw = val[key];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0
    ? raw
    : DEFAULT_RATE_LIMIT_CONFIG[key];
}

export async function getRateLimitConfig(organizationId?: string): Promise<RateLimitConfig> {
  const setting = organizationId
    ? await prisma.appSetting.findUnique({
        where: {
          organizationId_key: { organizationId, key: "rate_limit_config" },
        },
        select: { value: true },
      })
    : await prisma.appSetting.findFirst({
        where: { key: "rate_limit_config" },
        select: { value: true },
      });

  if (!setting || typeof setting.value !== "object" || Array.isArray(setting.value)) {
    return DEFAULT_RATE_LIMIT_CONFIG;
  }

  const val = setting.value as Record<string, unknown>;
  return {
    ipLimit: readNum(val, "ipLimit"),
    ipWindowSeconds: readNum(val, "ipWindowSeconds"),
    ipHourlyLimit: readNum(val, "ipHourlyLimit"),
    ipHourlyWindowSeconds: readNum(val, "ipHourlyWindowSeconds"),
    deviceLimit: readNum(val, "deviceLimit"),
    deviceWindowSeconds: readNum(val, "deviceWindowSeconds"),
    targetLimit: readNum(val, "targetLimit"),
    targetWindowSeconds: readNum(val, "targetWindowSeconds"),
    globalFaultReportLimit: readNum(val, "globalFaultReportLimit"),
    globalFaultReportWindowSeconds: readNum(val, "globalFaultReportWindowSeconds"),
    qrViewLimit: readNum(val, "qrViewLimit"),
    qrViewWindowSeconds: readNum(val, "qrViewWindowSeconds"),
    retentionDays: readNum(val, "retentionDays"),
  };
}

/**
 * Kiểm tra và tăng bộ đếm rate limit nguyên tử bằng một câu
 * INSERT ... ON CONFLICT ("key", "window_start") DO UPDATE SET count = LEAST(count + 1, cap)
 * WHERE count < cap RETURNING count.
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
  const cap = limit + 1;

  const count = await store.incrementAndGetCount(key, windowStart, cap);

  return {
    allowed: count <= limit,
    count,
    limit,
    remaining: Math.max(0, limit - count),
    windowStart,
    resetAt,
  };
}

/**
 * Kiểm tra rate limit cho API báo hỏng công khai:
 * - Khóa tổng toàn hệ thống (`global:fault-report`)
 * - Cửa sổ ngắn hạn theo IP (giảm một nửa nếu dùng khóa dự phòng không có IP tin cậy)
 * - Cửa sổ dài hạn theo giờ (`ipHourlyLimit` / `ipHourlyWindowSeconds`)
 * - Theo thiết bị và theo đối tượng (phòng/tài sản)
 */
export async function checkPublicFaultRateLimits(params: {
  headersList: { get(name: string): string | null };
  deviceHash: string;
  targetKey: string;
  config: RateLimitConfig;
  store?: RateLimitStore;
  nowMs?: number;
}): Promise<{ allowed: boolean; reason?: string }> {
  const { headersList, deviceHash, targetKey, config, store, nowMs } = params;

  const globalRes = await checkRateLimit(
    "global:fault-report",
    config.globalFaultReportLimit,
    config.globalFaultReportWindowSeconds,
    store,
    nowMs
  );
  if (!globalRes.allowed) {
    return { allowed: false, reason: "Hệ thống đang quá tải, vui lòng thử lại sau." };
  }

  const ipKeyInfo = buildIpRateLimitKey(headersList);
  if (ipKeyInfo.isFallback) {
    // Ghi nhận số lần dùng khóa dự phòng vào rate_limits (theo ngày) để phục vụ đo thực nghiệm
    await checkRateLimit("metric:no-trusted-ip", 1_000_000, 86400, store, nowMs).catch(() => null);
  }
  const effectiveIpLimit = ipKeyInfo.isFallback
    ? Math.max(1, Math.floor(config.ipLimit / 4))
    : config.ipLimit;

  const [ipShortRes, ipHourlyRes, deviceRes, targetRes] = await Promise.all([
    checkRateLimit(`short:${ipKeyInfo.key}`, effectiveIpLimit, config.ipWindowSeconds, store, nowMs),
    checkRateLimit(
      `hour:${ipKeyInfo.key}`,
      ipKeyInfo.isFallback ? Math.max(2, Math.floor(config.ipHourlyLimit / 4)) : config.ipHourlyLimit,
      config.ipHourlyWindowSeconds,
      store,
      nowMs
    ),
    checkRateLimit(deviceHash, config.deviceLimit, config.deviceWindowSeconds, store, nowMs),
    checkRateLimit(targetKey, config.targetLimit, config.targetWindowSeconds, store, nowMs),
  ]);

  if (!ipShortRes.allowed || !ipHourlyRes.allowed || !deviceRes.allowed || !targetRes.allowed) {
    return {
      allowed: false,
      reason: "Bạn đã gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau.",
    };
  }

  return { allowed: true };
}
