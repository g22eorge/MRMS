import { describe, expect, test } from "bun:test";
import { amountOwed, documentOwed, sumCreditedBase } from "@/lib/commercial/amount-owed";

const UGX = "UGX";
const cn = (totalAmount: number, currency = UGX, exchangeRateToBase: number | null = null) => ({
  totalAmount,
  currency,
  exchangeRateToBase,
});

describe("documentOwed", () => {
  test("paid in full, then credited and refunded: nothing owed", () => {
    // EIS/SAL/2026/11/0003: 2 chargers 160,000 paid in cash, one returned
    // (credit 80,000) and 80,000 refunded, so paidAmount is now 80,000.
    const r = documentOwed({ totalAmount: 160_000, paidAmount: 80_000, currency: UGX, creditNotes: [cn(80_000)] }, UGX);
    expect(r.doc.owed).toBe(0);
    expect(r.doc.inFavour).toBe(0);
    expect(r.doc.settled).toBe(true);
    expect(r.credited).toBe(80_000);
  });

  test("paid in full, credited but not refunded: credit in the customer's favour", () => {
    const r = documentOwed({ totalAmount: 160_000, paidAmount: 160_000, currency: UGX, creditNotes: [cn(80_000)] }, UGX);
    expect(r.doc.owed).toBe(0);
    expect(r.doc.inFavour).toBe(80_000);
    expect(r.doc.balance).toBe(-80_000);
    expect(r.doc.settled).toBe(true);
  });

  test("unpaid credit sale, credited: balance reduced, not cleared", () => {
    const r = documentOwed({ totalAmount: 160_000, paidAmount: 0, currency: UGX, creditNotes: [cn(80_000)] }, UGX);
    expect(r.doc.owed).toBe(80_000);
    expect(r.doc.settled).toBe(false);
  });

  test("part-paid, then credited: owes the rest after the credit", () => {
    const r = documentOwed({ totalAmount: 160_000, paidAmount: 50_000, currency: UGX, creditNotes: [cn(80_000)] }, UGX);
    expect(r.doc.owed).toBe(30_000);
    expect(r.doc.inFavour).toBe(0);
  });

  test("part-paid, credited for more than the rest: the difference is in their favour", () => {
    const r = documentOwed({ totalAmount: 160_000, paidAmount: 100_000, currency: UGX, creditNotes: [cn(80_000)] }, UGX);
    expect(r.doc.owed).toBe(0);
    expect(r.doc.inFavour).toBe(20_000);
  });

  test("several credit notes add up", () => {
    const r = documentOwed({ totalAmount: 300_000, paidAmount: 0, currency: UGX, creditNotes: [cn(100_000), cn(50_000)] }, UGX);
    expect(r.doc.owed).toBe(150_000);
  });

  test("no credit notes: total minus paid, as before", () => {
    expect(documentOwed({ totalAmount: 160_000, paidAmount: 60_000, currency: UGX }, UGX).doc.owed).toBe(100_000);
    expect(documentOwed({ totalAmount: 160_000, paidAmount: 160_000, currency: UGX, creditNotes: [] }, UGX).doc.settled).toBe(true);
  });

  test("foreign currency: paid in base, credited in USD, shown in USD", () => {
    // USD 100 at 3,800 = UGX 380,000, paid in full; USD 40 credited and refunded
    // (UGX 152,000), so paidAmount (base) is 228,000.
    const r = documentOwed(
      { totalAmount: 100, paidAmount: 228_000, currency: "USD", exchangeRateToBase: 3800, creditNotes: [cn(40, "USD", 3800)] },
      UGX,
    );
    expect(r.base.owed).toBe(0);
    expect(r.doc.owed).toBe(0);
    expect(r.doc.settled).toBe(true);
    expect(r.credited).toBe(40);
    expect(r.netPaid).toBe(60);
  });

  test("foreign currency: part-paid then credited, balance in document currency", () => {
    // USD 100 at 3,800; USD 30 paid (114,000 base); USD 20 credited.
    const r = documentOwed(
      { totalAmount: 100, paidAmount: 114_000, currency: "USD", exchangeRateToBase: 3800, creditNotes: [cn(20, "USD", 3800)] },
      UGX,
    );
    expect(r.doc.owed).toBe(50);
    expect(r.base.owed).toBe(190_000);
  });

  test("foreign credit note without its own rate uses the document's", () => {
    const r = documentOwed(
      { totalAmount: 100, paidAmount: 380_000, currency: "USD", exchangeRateToBase: 3800, creditNotes: [cn(100, "USD", null)] },
      UGX,
    );
    expect(r.doc.inFavour).toBe(100);
  });

  test("legacy foreign document with no rate uses the hint", () => {
    const r = documentOwed({ totalAmount: 100, paidAmount: 380_000, currency: "USD", creditNotes: [] }, UGX, 3800);
    expect(r.doc.settled).toBe(true);
    expect(r.rate).toBe(3800);
  });
});

describe("amountOwed / sumCreditedBase", () => {
  test("rounds to the currency's minor unit", () => {
    expect(amountOwed({ total: 10, credited: 3.333, netPaid: 3.333, currency: "USD" }).owed).toBe(3.33);
    expect(amountOwed({ total: 1000, credited: 0.4, netPaid: 999.4, currency: UGX }).settled).toBe(true);
  });

  test("mixed-currency credit notes convert to base", () => {
    expect(sumCreditedBase([cn(10, "USD", 3800), cn(5_000)], UGX)).toBe(43_000);
    expect(sumCreditedBase(null, UGX)).toBe(0);
  });
});
