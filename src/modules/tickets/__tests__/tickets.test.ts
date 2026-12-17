import { describe, expect, it } from "vitest";
import { TICKET_STATUS } from "@/lib/constants";
import { addTicketCostSchema } from "../schema";
import { isTicketTransitionAllowed } from "../service";

describe("Stage 3A: Maintenance Tickets State Machine & Cost Validation", () => {
  it("Bảng chuyển trạng thái cho phép đúng luồng và từ chối bước nhảy sai", () => {
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.NEW, TICKET_STATUS.ASSIGNED)
    ).toBe(true);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.ASSIGNED, TICKET_STATUS.IN_PROGRESS)
    ).toBe(true);
    expect(
      isTicketTransitionAllowed(
        TICKET_STATUS.IN_PROGRESS,
        TICKET_STATUS.WAITING_PARTS
      )
    ).toBe(true);
    expect(
      isTicketTransitionAllowed(
        TICKET_STATUS.WAITING_PARTS,
        TICKET_STATUS.IN_PROGRESS
      )
    ).toBe(true);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.IN_PROGRESS, TICKET_STATUS.DONE)
    ).toBe(true);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.DONE, TICKET_STATUS.ACCEPTED)
    ).toBe(true);
    // Từ chối nghiệm thu quay lại IN_PROGRESS
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.DONE, TICKET_STATUS.IN_PROGRESS)
    ).toBe(true);

    // Chuyển sai
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.NEW, TICKET_STATUS.ACCEPTED)
    ).toBe(false);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.NEW, TICKET_STATUS.DONE)
    ).toBe(false);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.ACCEPTED, TICKET_STATUS.CANCELLED)
    ).toBe(false);
    expect(
      isTicketTransitionAllowed(TICKET_STATUS.DONE, TICKET_STATUS.CANCELLED)
    ).toBe(false);
  });

  it("Chi phí chỉ chấp nhận số nguyên VND không âm (tránh sai số dấu phẩy động)", () => {
    const floatRejected = addTicketCostSchema.safeParse({
      ticketId: "tk_1",
      kind: "PARTS",
      amount: 12500.5,
      description: "Linh kiện",
    });
    expect(floatRejected.success).toBe(false);

    const negativeRejected = addTicketCostSchema.safeParse({
      ticketId: "tk_1",
      kind: "LABOR",
      amount: -1000,
      description: "",
    });
    expect(negativeRejected.success).toBe(false);

    const validInt = addTicketCostSchema.safeParse({
      ticketId: "tk_1",
      kind: "PARTS",
      amount: 350000,
      description: "Thay nguồn",
    });
    expect(validInt.success).toBe(true);
  });
});
