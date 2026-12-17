import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { APP_TIMEZONE, expandWeeklyOccurrences } from "../service";

describe("Stage 3B: Weekly Recurrence & Asia/Ho_Chi_Minh Timezone", () => {
  it("Sinh đúng 60 buổi lặp qua ranh giới tháng/năm theo múi giờ Asia/Ho_Chi_Minh", () => {
    const slots = expandWeeklyOccurrences({
      dayOfWeek: 1, // Thứ 2
      startDate: "2026-12-21",
      startTime: "07:00",
      endTime: "09:30",
      weekCount: 60,
    });

    expect(slots).toHaveLength(60);

    // Kiểm tra buổi đầu tiên: 2026-12-21 07:00 +07:00 = 00:00 UTC
    const firstVn = DateTime.fromJSDate(slots[0].startsAt, {
      zone: APP_TIMEZONE,
    });
    expect(firstVn.year).toBe(2026);
    expect(firstVn.month).toBe(12);
    expect(firstVn.day).toBe(21);
    expect(firstVn.hour).toBe(7);
    expect(firstVn.minute).toBe(0);
    expect(firstVn.weekday).toBe(1);

    // Kiểm tra qua ranh giới năm mới 2027 (tuần thứ 3: 2027-01-04)
    const thirdVn = DateTime.fromJSDate(slots[2].startsAt, {
      zone: APP_TIMEZONE,
    });
    expect(thirdVn.year).toBe(2027);
    expect(thirdVn.month).toBe(1);
    expect(thirdVn.day).toBe(4);
    expect(thirdVn.hour).toBe(7);

    // Kiểm tra buổi cuối cùng (tuần 60) vẫn giữ đúng 07:00 - 09:30 giờ VN
    const lastStartVn = DateTime.fromJSDate(slots[59].startsAt, {
      zone: APP_TIMEZONE,
    });
    const lastEndVn = DateTime.fromJSDate(slots[59].endsAt, {
      zone: APP_TIMEZONE,
    });
    expect(lastStartVn.hour).toBe(7);
    expect(lastEndVn.hour).toBe(9);
    expect(lastEndVn.minute).toBe(30);
    expect(lastStartVn.weekday).toBe(1);
  });
});
