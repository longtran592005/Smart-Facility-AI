import { beforeEach, describe, expect, it } from "vitest";
import { checkRequiredRuntimeEnv } from "@/lib/env";
import {
  buildIpRateLimitKey,
  checkPublicFaultRateLimits,
  checkRateLimit,
  DEFAULT_RATE_LIMIT_CONFIG,
  hashWithSalt,
  type RateLimitStore,
} from "@/lib/rate-limit";
import { generatePublicToken, resolvePublicToken, type PublicTokenStore } from "../service";

describe("QR public token & Rate limit (2A)", () => {
  beforeEach(() => {
    process.env.RATE_LIMIT_SALT = "test-salt-for-unit-tests-only-123456";
    process.env.DATABASE_URL = "postgresql://localhost/test";
    process.env.BETTER_AUTH_SECRET = "test-secret-key-minimum-32-characters";
  });

  it("generatePublicToken tạo chuỗi >= 16 ký tự base62 ngẫu nhiên không trùng", () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = generatePublicToken(16);
      expect(token).toMatch(/^[0-9A-Za-z]{16}$/);
      tokens.add(token);
    }
    expect(tokens.size).toBe(200);
  });

  it("resolvePublicToken tra cứu song song, chỉ trả thông tin tối thiểu và vô hiệu hóa token cũ", async () => {
    let currentAssetToken = "AbCdEfGh12345678";

    const store: PublicTokenStore = {
      async findAssetByToken(token) {
        if (token !== currentAssetToken) return null;
        return {
          id: "asset_1",
          organizationId: "org_1",
          assetCode: "F209-M15",
          name: "Máy tính F2.09",
          status: "ACTIVE",
          location: { code: "F2.09", name: "Phòng F2.09" },
        };
      },
      async findLocationByToken(token) {
        if (token !== "LocToken12345678") return null;
        return {
          id: "loc_1",
          organizationId: "org_1",
          code: "F2.09",
          name: "Phòng F2.09",
          status: "ACTIVE",
        };
      },
      async findStatusDisplay() {
        return { name: "Hoạt động", color: "#16a34a" };
      },
      async findActiveCategories() {
        return [{ id: "cat_pc", code: "PC", name: "Máy tính", trackingMode: "SERIALIZED" }];
      },
    };

    const assetRes = await resolvePublicToken(currentAssetToken, store);
    expect(assetRes).not.toBeNull();
    expect(assetRes?.kind).toBe("ASSET");
    if (assetRes?.kind === "ASSET") {
      expect(assetRes.assetCode).toBe("F209-M15");
      expect(assetRes.roomCode).toBe("F2.09");
      expect("path" in assetRes).toBe(false);
      expect("notes" in assetRes).toBe(false);
    }

    const locRes = await resolvePublicToken("LocToken12345678", store);
    expect(locRes?.kind).toBe("LOCATION");

    expect(await resolvePublicToken("InvalidToken1234", store)).toBeNull();
    expect(await resolvePublicToken("short", store)).toBeNull();

    const oldToken = currentAssetToken;
    currentAssetToken = generatePublicToken(16);
    expect(await resolvePublicToken(oldToken, store)).toBeNull();
    expect(await resolvePublicToken(currentAssetToken, store)).not.toBeNull();
  });

  it("gửi header x-forwarded-for giả khác nhau KHÔNG làm đổi khóa rate limit", () => {
    const h1 = new Headers({
      "x-forwarded-for": "1.2.3.4",
      "x-vercel-forwarded-for": "198.51.100.10",
    });
    const h2 = new Headers({
      "x-forwarded-for": "5.6.7.8",
      "x-vercel-forwarded-for": "198.51.100.10",
    });

    const k1 = buildIpRateLimitKey(h1);
    const k2 = buildIpRateLimitKey(h2);
    expect(k1.isFallback).toBe(false);
    expect(k1.key).toBe(k2.key);
    expect(k1.key).not.toContain("198.51.100.10");

    // Khi chỉ có x-forwarded-for giả mà không có header nền tảng -> dùng khóa dự phòng
    const spoofOnly1 = buildIpRateLimitKey(new Headers({ "x-forwarded-for": "9.9.9.9" }));
    const spoofOnly2 = buildIpRateLimitKey(new Headers({ "x-forwarded-for": "8.8.8.8" }));
    expect(spoofOnly1).toEqual({ key: "ip:no-trusted-ip", isFallback: true });
    expect(spoofOnly2).toEqual({ key: "ip:no-trusted-ip", isFallback: true });
  });

  it("checkRateLimit dừng tăng ở cap (limit + 1) và kiểm tra cửa sổ thứ hai theo giờ", async () => {
    const counters = new Map<string, number>();
    const store: RateLimitStore = {
      async incrementAndGetCount(key, windowStart, cap) {
        const k = `${key}:${windowStart.toISOString()}`;
        const cur = counters.get(k) ?? 0;
        if (cur >= cap) return cap;
        const next = Math.min(cur + 1, cap);
        counters.set(k, next);
        return next;
      },
    };

    const rawIp = "203.0.113.42";
    const hashed = hashWithSalt("ip", rawIp);
    expect(hashed).not.toContain(rawIp);

    const fixedNow = 1_700_000_000_000;
    for (let i = 1; i <= 5; i++) {
      const r = await checkRateLimit(hashed, 5, 600, store, fixedNow);
      expect(r.allowed).toBe(true);
      expect(r.count).toBe(i);
    }
    const over1 = await checkRateLimit(hashed, 5, 600, store, fixedNow);
    const over2 = await checkRateLimit(hashed, 5, 600, store, fixedNow);
    expect(over1.allowed).toBe(false);
    expect(over1.count).toBe(6);
    expect(over2.allowed).toBe(false);
    expect(over2.count).toBe(6); // Chạm trần cap = 6

    // Kiểm tra cửa sổ thứ hai theo giờ: gửi ở các cửa sổ 10 phút khác nhau nhưng cùng 1 giờ vẫn bị chặn khi vượt ipHourlyLimit
    const testConfig = {
      ...DEFAULT_RATE_LIMIT_CONFIG,
      ipLimit: 2,
      ipHourlyLimit: 3,
      deviceLimit: 100,
      targetLimit: 100,
    };
    const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.99" });
    const t0 = 3_600_000 * 100; // Đầu giờ
    expect(
      (
        await checkPublicFaultRateLimits({
          headersList: headers,
          deviceHash: "dev_1",
          targetKey: "target_1",
          config: testConfig,
          store,
          nowMs: t0,
        })
      ).allowed
    ).toBe(true);
    expect(
      (
        await checkPublicFaultRateLimits({
          headersList: headers,
          deviceHash: "dev_1",
          targetKey: "target_1",
          config: testConfig,
          store,
          nowMs: t0 + 1000,
        })
      ).allowed
    ).toBe(true);
    // Sang cửa sổ 10 phút tiếp theo trong cùng giờ -> short window reset, nhưng tổng trong giờ đã = 3
    expect(
      (
        await checkPublicFaultRateLimits({
          headersList: headers,
          deviceHash: "dev_1",
          targetKey: "target_1",
          config: testConfig,
          store,
          nowMs: t0 + 600_000,
        })
      ).allowed
    ).toBe(true);
    expect(
      (
        await checkPublicFaultRateLimits({
          headersList: headers,
          deviceHash: "dev_1",
          targetKey: "target_1",
          config: testConfig,
          store,
          nowMs: t0 + 601_000,
        })
      ).allowed
    ).toBe(false);
  });

  it("thiếu RATE_LIMIT_SALT sẽ báo lỗi cấu hình rõ ràng", () => {
    delete process.env.RATE_LIMIT_SALT;
    const envCheck = checkRequiredRuntimeEnv();
    expect(envCheck.ok).toBe(false);
    expect(envCheck.missing).toContain("RATE_LIMIT_SALT");
    expect(() => hashWithSalt("ip", "1.1.1.1")).toThrow(/RATE_LIMIT_SALT/);
  });
});
