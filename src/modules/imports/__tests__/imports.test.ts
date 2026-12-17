import { describe, expect, it } from "vitest";
import { parseSpreadsheetBuffer } from "../service";

describe("Stage 3C: Spreadsheet Parser & Validation", () => {
  it("Từ chối tệp sai định dạng hoặc vượt quá 2MB", async () => {
    await expect(
      parseSpreadsheetBuffer(Buffer.from("abc"), "malware.exe")
    ).rejects.toThrow("Chỉ hỗ trợ định dạng .xlsx hoặc .csv.");

    const bigBuffer = Buffer.alloc(2 * 1024 * 1024 + 10);
    await expect(
      parseSpreadsheetBuffer(bigBuffer, "big.csv")
    ).rejects.toThrow("Tệp vượt quá giới hạn 2 MB.");
  });

  it("Đọc đúng CSV tiếng Việt có dấu UTF-8", async () => {
    const csv =
      "\uFEFFparty,room,title,dayOfWeek,startTime,endTime,startDate,weekCount\r\n" +
      "CNTT-K18A,F2.09,Thực hành Cơ sở dữ liệu,2,07:00,09:30,2027-02-15,10\r\n";
    const res = await parseSpreadsheetBuffer(
      Buffer.from(csv, "utf8"),
      "tkb.csv"
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].title).toBe("Thực hành Cơ sở dữ liệu");
    expect(res.rows[0].room).toBe("F2.09");
  });
});
