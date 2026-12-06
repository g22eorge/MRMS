import { describe, expect, test } from "bun:test";

import { quoteAcceptance } from "@/lib/reports/quote-acceptance";

describe("quotes accepted, out of quotes sent", () => {
  test("drafts are not in the divisor", () => {
    const q = quoteAcceptance([["DRAFT", 6], ["SENT", 2], ["ACCEPTED", 2]]);
    expect(q.sent).toBe(4);
    expect(q.accepted).toBe(2);
    expect(q.ratePct).toBe(50);
  });

  test("rejected and expired quotations were sent; void ones are left out", () => {
    const q = quoteAcceptance([["SENT", 1], ["ACCEPTED", 1], ["REJECTED", 1], ["EXPIRED", 1], ["VOID", 5]]);
    expect(q.sent).toBe(4);
    expect(q.expired).toBe(1);
    expect(q.ratePct).toBe(25);
  });

  test("only drafts: nothing was sent, so there is no rate", () => {
    const q = quoteAcceptance([["DRAFT", 3]]);
    expect(q.sent).toBe(0);
    expect(q.ratePct).toBeNull();
  });

  test("no quotations at all", () => {
    expect(quoteAcceptance([])).toEqual({ sent: 0, accepted: 0, expired: 0, ratePct: null });
  });

  test("reads a Map of counts", () => {
    expect(quoteAcceptance(new Map([["ACCEPTED", 3], ["SENT", 1]])).ratePct).toBe(75);
  });
});
