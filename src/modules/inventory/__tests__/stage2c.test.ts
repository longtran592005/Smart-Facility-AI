import { describe, expect, it } from "vitest";
import { verifyCronSecret } from "@/app/api/cron/cleanup/route";
import { saveInventoryDraftSchema } from "../schema";

describe("Stage 2C: Inventory, Notifications & Cron", () => {
  it("Cron từ chối khi thiếu hoặc sai CRON_SECRET, chấp nhận khi đúng Bearer", () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "super_secret_cron_value_123456";

    try {
      expect(verifyCronSecret(null)).toBe(false);
      expect(verifyCronSecret("Bearer wrong_secret")).toBe(false);
      expect(verifyCronSecret("super_secret_cron_value_123456")).toBe(false);
      expect(verifyCronSecret("Bearer super_secret_cron_value_123456")).toBe(
        true
      );
    } finally {
      if (prev === undefined) {
        delete process.env.CRON_SECRET;
      } else {
        process.env.CRON_SECRET = prev;
      }
    }
  });

  it("saveInventoryDraftSchema kiểm tra số lượng không âm", () => {
    const invalid = saveInventoryDraftSchema.safeParse({
      sessionId: "sess_1",
      items: [
        {
          recordId: "rec_1",
          result: "OK",
          countedQty: -1,
        },
      ],
    });
    expect(invalid.success).toBe(false);

    const valid = saveInventoryDraftSchema.safeParse({
      sessionId: "sess_1",
      items: [
        {
          recordId: "rec_1",
          result: "OK",
          countedQty: 20,
          countedBrokenQty: 2,
        },
      ],
    });
    expect(valid.success).toBe(true);
  });
});
