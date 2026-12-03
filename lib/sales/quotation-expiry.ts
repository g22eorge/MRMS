import type { QuotationStatus } from "@prisma/client";

import { eatDateKey } from "@/lib/date-eat";

/**
 * When a quotation's offer has run out, and what follows from that.
 *
 * A quotation is good through the whole of its valid-until day, counted in the
 * organisation's own time zone. Once expired it cannot be approved, by the
 * client or by staff on the client's behalf: the price was promised until a
 * date, and staff renew it (a new date) before anyone agrees to it.
 */

type Dated = { status: QuotationStatus; validUntil: Date | null };

/** Valid-until is stored as a calendar day at UTC midnight. */
const dayKey = (validUntil: Date) => validUntil.toISOString().slice(0, 10);

export function quotationHasExpired(q: Dated, now = new Date(), zone?: string | null): boolean {
  if (q.status === "EXPIRED") return true;
  if (q.status === "ACCEPTED") return false;
  return q.validUntil != null && dayKey(q.validUntil) < eatDateKey(now, zone);
}

/** Why this quotation may not be approved now, fit to show; null when it may. */
export function quotationApprovalRefusal(q: Dated, now = new Date(), zone?: string | null): string | null {
  if (!quotationHasExpired(q, now, zone)) return null;
  return "This quotation has expired. Give it a new valid-until date before it is approved.";
}

const RENEWABLE: QuotationStatus[] = ["DRAFT", "SENT", "REJECTED", "EXPIRED"];

/**
 * What a quotation becomes when staff give it a new valid-until day
 * (YYYY-MM-DD, today or later). An expired one reopens as sent, or as a draft
 * if it never went out; with `edit` it always becomes a draft, so its details
 * and prices can change before it goes out again. Null when it cannot be
 * renewed that way.
 */
export function renewedQuotation(
  q: { status: QuotationStatus; sentAt: Date | null },
  validUntil: string,
  now = new Date(),
  zone?: string | null,
  options: { edit?: boolean } = {},
): { status: QuotationStatus; validUntil: Date } | null {
  if (!RENEWABLE.includes(q.status)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) return null;
  const date = new Date(validUntil);
  if (Number.isNaN(date.getTime()) || validUntil < eatDateKey(now, zone)) return null;
  const status: QuotationStatus = options.edit ? "DRAFT" : q.status === "EXPIRED" ? (q.sentAt ? "SENT" : "DRAFT") : q.status;
  return { status, validUntil: date };
}
