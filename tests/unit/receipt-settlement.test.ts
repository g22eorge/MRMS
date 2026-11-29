import { describe, expect, test } from "bun:test";
import { receiptSettlement } from "@/lib/pdf/receipt-settlement";

const cn = (totalAmount: number) => ({ totalAmount, currency: "UGX", exchangeRateToBase: null });

describe("receiptSettlement", () => {
  test("paid, part returned and refunded: settled, with the credit shown", () => {
    const r = receiptSettlement({ totalAmount: 160_000, paidAmount: 80_000, currency: "UGX", creditNotes: [cn(80_000)] }, "UGX", "UGX");
    expect(r.rows.map((x) => x.label)).toEqual(["Credited", "Paid (net of refunds)"]);
    expect(r.closing).toEqual({ label: "Settled in full", value: null, owing: false });
    expect(r.paid).toBe(80_000);
  });

  test("part-paid: balance due", () => {
    const r = receiptSettlement({ totalAmount: 160_000, paidAmount: 60_000, currency: "UGX" }, "UGX", "UGX");
    expect(r.rows.map((x) => x.label)).toEqual(["Paid"]);
    expect(r.closing.label).toBe("Balance due");
    expect(r.closing.owing).toBe(true);
    expect(r.closing.value).toContain("100,000");
  });

  test("credited but not yet refunded: credit remaining", () => {
    const r = receiptSettlement({ totalAmount: 160_000, paidAmount: 160_000, currency: "UGX", creditNotes: [cn(80_000)] }, "UGX", "UGX");
    expect(r.closing.label).toBe("Credit remaining");
    expect(r.closing.value).toContain("80,000");
  });
});
