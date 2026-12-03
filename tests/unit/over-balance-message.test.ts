import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { overBalanceMessage } from "@/lib/commercial/payment-refusals";

/**
 * A payment larger than what is owed is refused. The invoice page used to say
 * only "Overpayment", while the receipts page and collections each worded the
 * same refusal their own way. One sentence now, and it states the balance, so
 * the person at the counter knows what to enter instead.
 */
describe("the refusal for a payment over the balance", () => {
  it("states what is still outstanding", () => {
    expect(overBalanceMessage({ owed: 250_000, currency: "UGX" })).toBe(
      "That is more than the outstanding balance of UGX 250,000.",
    );
  });

  it("keeps the invoice's own currency", () => {
    expect(overBalanceMessage({ owed: 120.5, currency: "USD" })).toContain("120.50");
  });

  it("says so when nothing is owed at all", () => {
    expect(overBalanceMessage({ owed: 0, currency: "UGX" })).toBe("Nothing is outstanding on this invoice.");
  });

  it("is what every invoice-payment screen shows", () => {
    for (const f of [
      "app/api/invoices/add-payment/route.ts",
      "app/(app)/documents/receipts/page.tsx",
      "app/(app)/payout-followups/actions.ts",
    ]) {
      expect(readFileSync(f, "utf8")).toContain("overBalanceMessage(result)");
    }
    expect(readFileSync("app/api/invoices/add-payment/route.ts", "utf8")).not.toContain('"Overpayment"');
  });
});
