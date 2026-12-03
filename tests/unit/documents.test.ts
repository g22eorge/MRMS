import { describe, it, expect } from "bun:test";
import {
  canGenerateInvoiceForStatus,
  canGenerateQuotationForStatus,
} from "../../lib/documents";

describe("canGenerateInvoiceForStatus()", () => {
  it("permits READY_FOR_PICKUP, COMPLETED, and CLOSED", () => {
    expect(canGenerateInvoiceForStatus("READY_FOR_PICKUP")).toBe(true);
    expect(canGenerateInvoiceForStatus("COMPLETED")).toBe(true);
    expect(canGenerateInvoiceForStatus("CLOSED")).toBe(true);
  });

  it("denies all earlier statuses", () => {
    const denied = [
      "RECEIVED", "DIAGNOSING", "REFERRED",
      "AWAITING_APPROVAL", "IN_REPAIR",
      "PENDING_EXTERNAL_ASSIGNMENT", "IN_EXTERNAL_REPAIR",
    ] as const;
    for (const s of denied) {
      expect(canGenerateInvoiceForStatus(s)).toBe(false);
    }
  });
});

// ── canGenerateQuotationForStatus() ──────────────────────────────────────────

describe("canGenerateQuotationForStatus()", () => {
  it("permits statuses from DIAGNOSING onwards", () => {
    const allowed = [
      "DIAGNOSING", "REFERRED", "AWAITING_APPROVAL",
      "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED", "CLOSED",
      "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL",
    ] as const;
    for (const s of allowed) {
      expect(canGenerateQuotationForStatus(s)).toBe(true);
    }
  });

  it("denies RECEIVED (too early — no diagnosis yet)", () => {
    expect(canGenerateQuotationForStatus("RECEIVED")).toBe(false);
  });

  it("denies PENDING_EXTERNAL_ASSIGNMENT", () => {
    expect(canGenerateQuotationForStatus("PENDING_EXTERNAL_ASSIGNMENT")).toBe(false);
  });
});
