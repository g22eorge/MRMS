import { describe, expect, it } from "bun:test";

import {
  DEFAULT_DRAFT_STALE_DAYS,
  buildQuoteFollowUpMessages,
  computeQuoteDaysPending,
  canExpireQuotationDrafts,
  canSendQuoteFollowUps,
  shouldExpireQuotationDraft,
} from "../../lib/commercial/quote-followups";

describe("quote follow-ups", () => {
  it("computes days pending from anchor date", () => {
    const anchor = new Date("2026-07-01T12:00:00Z");
    const now = new Date("2026-07-04T12:00:00Z");
    expect(computeQuoteDaysPending({ anchor, now })).toBe(3);
  });

  it("builds follow-up copy with the customer's portal link, never a staff-only /api link", () => {
    const copy = buildQuoteFollowUpMessages({
      recipientName: "Jane",
      quoteNumber: "QT-1001",
      totalAmount: 150000,
      currency: "UGX",
      daysPending: 5,
      portalUrl: "https://app.example.com/portal/documents",
    });
    expect(copy.whatsappBody).toContain("QT-1001");
    expect(copy.emailBody).toContain("https://app.example.com/portal/documents");
    expect(copy.emailBody).not.toContain("/api/");
    const noPortal = buildQuoteFollowUpMessages({ recipientName: "Jane", quoteNumber: "QT-1001", currency: "UGX", daysPending: 5 });
    expect(noPortal.whatsappBody).not.toContain("http");
  });

  it("expires drafts past validUntil", () => {
    expect(
      shouldExpireQuotationDraft(
        {
          status: "DRAFT",
          createdAt: new Date("2026-07-01"),
          validUntil: new Date("2026-07-10"),
        },
        { now: new Date("2026-07-11") },
      ),
    ).toBe(true);
  });

  it("keeps a draft through its last valid day", () => {
    const draft = { status: "DRAFT" as const, createdAt: new Date("2026-07-01"), validUntil: new Date("2026-07-10") };
    const midday = new Date("2026-07-10T09:00:00Z");
    expect(shouldExpireQuotationDraft(draft, { now: midday, today: new Date("2026-07-09T21:00:00Z") })).toBe(false);
    expect(shouldExpireQuotationDraft(draft, { now: new Date("2026-07-11T09:00:00Z"), today: new Date("2026-07-10T21:00:00Z") })).toBe(true);
  });

  it("expires drafts older than stale threshold", () => {
    const createdAt = new Date("2026-06-01");
    const now = new Date("2026-07-14");
    expect(
      shouldExpireQuotationDraft(
        { status: "DRAFT", createdAt, validUntil: null },
        { now, staleDays: DEFAULT_DRAFT_STALE_DAYS },
      ),
    ).toBe(true);
  });

  it("does not expire non-draft quotations", () => {
    expect(
      shouldExpireQuotationDraft(
        { status: "SENT", createdAt: new Date("2026-01-01"), validUntil: null },
        { now: new Date("2026-07-14") },
      ),
    ).toBe(false);
  });

  it("offers each action only to someone it accepts", () => {
    for (const role of ["FINANCE", "FRONT_DESK"] as const) {
      expect(canSendQuoteFollowUps({ role })).toBe(false);
      expect(canExpireQuotationDrafts({ role })).toBe(false);
    }
    expect(canSendQuoteFollowUps({ role: "ADMIN" })).toBe(true);
    expect(canExpireQuotationDrafts({ role: "OPS" })).toBe(true);
  });
});
