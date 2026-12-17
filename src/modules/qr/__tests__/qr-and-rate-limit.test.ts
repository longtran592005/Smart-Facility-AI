import { describe, expect, it } from "vitest";
import { checkRateLimit, hashWithSalt, type RateLimitStore } from "@/lib/rate-limit";
import { generatePublicToken, resolvePublicToken, type PublicTokenStore } from "../service";

describe("QR public token & Rate limit (2A)", () => {
  it("generatePublicToken tạo chuỗi >= 16 ký tự base62 ngẫu nhiên không trùng", () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = generatePublicToken(16);
      expect(token).toMatch(/^[0-9A-Za-z]{16}$/);
      tokens.add(token);
    }
    expect(tokens.size).toBe(200);
  });

  it("resolvePublicToken chỉ trả thông tin tối thiểu, từ chối token lạ và vô hiệu hóa token cũ khi thu hồi", async () => {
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

    // Token không tồn tại / sai định dạng -> null
    expect(await resolvePublicToken("InvalidToken1234", store)).toBeNull();
    expect(await resolvePublicToken("short", store)).toBeNull();

    // Thu hồi token cũ -> token cũ không còn hiệu lực
    const oldToken = currentAssetToken;
    currentAssetToken = generatePublicToken(16);
    expect(await resolvePublicToken(oldToken, store)).toBeNull();
    expect(await resolvePublicToken(currentAssetToken, store)).not.toBeNull();
  });

  it("checkRateLimit đếm chính xác theo cửa sổ và hashWithSalt không lộ IP gốc", async () => {
    const counters = new Map<string, number>();
    const store: RateLimitStore = {
      async incrementAndGetCount(key, windowStart) {
        const k = `${key}:${windowStart.toISOString()}`;
        const next = (counters.get(k) ?? 0) + 1;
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
    const over = await checkRateLimit(hashed, 5, 600, store, fixedNow);
    expect(over.allowed).toBe(false);
    expect(over.count).toBe(6);
    expect(over.remaining).toBe(0);
  });
});
