import { describe, expect, test } from "bun:test";

import { billHistoryLine, movementHref } from "@/lib/inventory/doc-lines";

const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");

describe("billHistoryLine", () => {
  test("a cancelled bill owes nothing", () => {
    expect(billHistoryLine({ status: "CANCELLED", totalAmount: 150000, paidAmount: 0, currency: "UGX", dueAt: null }, fmt)).toBe("Cancelled");
  });

  test("a paid bill says paid", () => {
    expect(billHistoryLine({ status: "PAID", totalAmount: 1000, paidAmount: 1000, currency: "UGX", dueAt: null }, fmt)).toBe("Paid");
  });

  test("an open bill shows what is left, and the due date only when there is one", () => {
    const open = { status: "POSTED", totalAmount: 140000, paidAmount: 40000, currency: "UGX" };
    expect(billHistoryLine({ ...open, dueAt: null }, fmt)).toBe("UGX 100,000 still to pay");
    expect(billHistoryLine({ ...open, dueAt: new Date("2026-12-31T00:00:00Z") }, fmt)).toBe("due 2026-12-31, UGX 100,000 still to pay");
  });
});


describe("movementHref", () => {
  const base = { sourceType: null, sourceId: null, jobId: null, saleId: null, reason: null };

  test("a delivery or a stock count links to its record", () => {
    expect(movementHref({ ...base, sourceType: "GRN", sourceId: "g1" })).toBe("/inventory/goods-received/g1");
    expect(movementHref({ ...base, sourceType: "STOCK_COUNT", sourceId: "c1" })).toBe("/inventory/stock-counts/c1");
  });

  test("a job or a sale links to it", () => {
    expect(movementHref({ ...base, jobId: "j1" })).toBe("/jobs/j1");
    expect(movementHref({ ...base, saleId: "s1" })).toBe("/pos/s1");
  });

  test("an invoice is found by the number its note starts with", () => {
    expect(movementHref({ ...base, reason: "Invoice EIS/INV/2026/0036: matched to stock" })).toBe("/documents/invoices/EIS-INV-2026-0036");
  });

  test("a hand adjustment links nowhere", () => {
    expect(movementHref({ ...base, sourceType: "ADJUSTMENT", reason: "Broken in the shop" })).toBeNull();
  });
});
