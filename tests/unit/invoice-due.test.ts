import { describe, expect, it } from "bun:test";
import { invoiceDueDate } from "@/lib/finance/invoice-due";
import { templateName } from "@/lib/notifications/template-names";

describe("invoiceDueDate()", () => {
  it("keeps the invoice's own due date", () => {
    const due = new Date("2026-12-20T00:00:00Z");
    expect(invoiceDueDate({ dueDate: due, issuedAt: new Date("2026-12-01T00:00:00Z") }, 30)).toBe(due);
  });

  it("with none, is the days to pay after issue", () => {
    expect(invoiceDueDate({ dueDate: null, issuedAt: new Date("2026-12-01T00:00:00Z") }, 30).toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });
});

describe("templateName()", () => {
  it("names the codes in words", () => {
    expect(templateName("READY_FOR_PICKUP_NUDGE_1")).toBe("Ready for collection reminder 1");
    expect(templateName("JOB_CREATED")).toBe("Job booked in");
  });

  it("falls back to the code's own words", () => {
    expect(templateName("SOMETHING_NEW")).toBe("Something new");
  });
});
