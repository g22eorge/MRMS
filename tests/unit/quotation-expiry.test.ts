import { describe, expect, test } from "bun:test";

import { quotationApprovalRefusal, quotationHasExpired, renewedQuotation } from "@/lib/sales/quotation-expiry";

// 10 March 2027, mid-morning in Kampala.
const now = new Date("2027-03-10T07:30:00Z");
const day = (key: string) => new Date(key);

describe("when a quotation has expired", () => {
  test("it is good through the whole of its last day, and expired the day after", () => {
    expect(quotationHasExpired({ status: "SENT", validUntil: day("2027-03-10") }, now)).toBe(false);
    expect(quotationHasExpired({ status: "SENT", validUntil: day("2027-03-09") }, now)).toBe(true);
  });

  test("the last day is counted where the shop is, not in UTC", () => {
    // 22:30 UTC on the 10th is already the 11th in Kampala.
    const lateEvening = new Date("2027-03-10T22:30:00Z");
    expect(quotationHasExpired({ status: "SENT", validUntil: day("2027-03-10") }, lateEvening)).toBe(true);
    expect(quotationHasExpired({ status: "SENT", validUntil: day("2027-03-10") }, lateEvening, "America/New_York")).toBe(false);
  });

  test("no date means it stays open, unless it was marked expired", () => {
    expect(quotationHasExpired({ status: "SENT", validUntil: null }, now)).toBe(false);
    expect(quotationHasExpired({ status: "EXPIRED", validUntil: null }, now)).toBe(true);
  });

  test("an accepted quotation is never expired: the client agreed in time", () => {
    expect(quotationHasExpired({ status: "ACCEPTED", validUntil: day("2027-01-01") }, now)).toBe(false);
  });
});

describe("approving", () => {
  test("an expired quotation is refused, with what to do about it", () => {
    expect(quotationApprovalRefusal({ status: "SENT", validUntil: day("2027-03-01") }, now)).toContain("expired");
    expect(quotationApprovalRefusal({ status: "EXPIRED", validUntil: null }, now)).toContain("expired");
  });

  test("a quotation still in date is not", () => {
    expect(quotationApprovalRefusal({ status: "SENT", validUntil: day("2027-03-20") }, now)).toBeNull();
    expect(quotationApprovalRefusal({ status: "REJECTED", validUntil: null }, now)).toBeNull();
  });
});

describe("renewing", () => {
  test("a new date in the future reopens an expired quotation as sent, or as a draft if it never went out", () => {
    expect(renewedQuotation({ status: "EXPIRED", sentAt: day("2027-02-01") }, "2027-03-24", now)).toEqual({ status: "SENT", validUntil: day("2027-03-24") });
    expect(renewedQuotation({ status: "EXPIRED", sentAt: null }, "2027-03-24", now)).toEqual({ status: "DRAFT", validUntil: day("2027-03-24") });
  });

  test("a quotation that is only past its date keeps its status", () => {
    expect(renewedQuotation({ status: "SENT", sentAt: day("2027-02-01") }, "2027-03-10", now)).toEqual({ status: "SENT", validUntil: day("2027-03-10") });
  });

  test("reopened to edit, it becomes a draft whatever it was, so details and prices can change", () => {
    expect(renewedQuotation({ status: "EXPIRED", sentAt: day("2027-02-01") }, "2027-03-24", now, null, { edit: true })).toEqual({ status: "DRAFT", validUntil: day("2027-03-24") });
    expect(renewedQuotation({ status: "SENT", sentAt: day("2027-02-01") }, "2027-03-24", now, null, { edit: true })).toEqual({ status: "DRAFT", validUntil: day("2027-03-24") });
  });

  test("a date already past, or no date, is refused", () => {
    expect(renewedQuotation({ status: "EXPIRED", sentAt: null }, "2027-03-09", now)).toBeNull();
    expect(renewedQuotation({ status: "EXPIRED", sentAt: null }, "", now)).toBeNull();
    expect(renewedQuotation({ status: "EXPIRED", sentAt: null }, "not a date", now)).toBeNull();
  });

  test("a decided or void quotation cannot be renewed", () => {
    expect(renewedQuotation({ status: "ACCEPTED", sentAt: null }, "2027-03-24", now)).toBeNull();
    expect(renewedQuotation({ status: "VOID", sentAt: null }, "2027-03-24", now)).toBeNull();
  });
});
