import { describe, expect, it } from "bun:test";

import { plainCode, plainDetails } from "@/lib/ui/plain-words";

/** Stored codes and raw records are for the database; people read words. */
describe("plain words for stored codes", () => {
  it("turns a stored code into a sentence-case phrase", () => {
    expect(plainCode("BRANDING_UPDATED")).toBe("Branding updated");
    expect(plainCode("FRONT_DESK")).toBe("Front desk");
    expect(plainCode("job.status_change")).toBe("Job status change");
    expect(plainCode("NOT_CONFIGURED")).toBe("Not configured");
    expect(plainCode("GoodsReceived")).toBe("Goods received");
    expect(plainCode("PurchaseOrder")).toBe("Purchase order");
  });

  it("leaves text that is already words alone, and copes with nothing", () => {
    expect(plainCode("Invoice paid")).toBe("Invoice paid");
    expect(plainCode("")).toBe("");
    expect(plainCode(null)).toBe("");
  });

  it("reads a stored record as 'name: value' pairs, without braces or quotes", () => {
    expect(plainDetails('{"companyName":"Acme","vatRate":18,"active":true}')).toBe("Company name: Acme, Vat rate: 18, Active: yes");
  });

  it("shows a stored date as a date, not a machine timestamp", () => {
    expect(plainDetails('{"dueAt":"2026-12-20T00:00:00.000Z"}')).toBe("Due at: 20 Dec 2026");
  });

  it("summarises nested values instead of printing them raw", () => {
    expect(plainDetails('{"lines":[{"a":1},{"a":2}],"meta":{"x":1},"note":null}')).toBe("Lines: 2 items, Meta: 1 detail, Note: none");
  });

  it("shows a stored code inside a record as words, and leaves short capitals such as a currency alone", () => {
    expect(plainDetails('{"plan":"PREMIUM","billingStatus":"PAST_DUE","currency":"UGX"}')).toBe(
      "Plan: Premium, Billing status: Past due, Currency: UGX",
    );
  });

  it("shows a dash for nothing and keeps unreadable text as it is", () => {
    expect(plainDetails(null)).toBe("-");
    expect(plainDetails("plain note")).toBe("plain note");
  });

  it("keeps a long record short", () => {
    const long = JSON.stringify(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field${i}`, "value"])));
    expect(plainDetails(long).length).toBeLessThanOrEqual(181);
    expect(plainDetails(long).endsWith("…")).toBe(true);
  });
});

describe("a job status in the business's words", () => {
  it("words a status by the trade, and leaves other fields alone", () => {
    const json = JSON.stringify({ status: "IN_REPAIR", note: "IN_REPAIR" });
    expect(plainDetails(json, { status: (code) => (code === "IN_REPAIR" ? "Working" : null) })).toBe("Status: Working, Note: In repair");
  });

  it("reads as repair's plain words without a trade", () => {
    expect(plainDetails(JSON.stringify({ toStatus: "IN_REPAIR" }))).toBe("To status: In repair");
  });
});
