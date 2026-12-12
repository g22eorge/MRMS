import type { BadgeTone } from "@/components/ui/StatusBadge";

/** A payment, or a notice from Pesapal that did not lead to one. */
export type PaymentKind = "payments" | "notices";

/**
 * What became of one billing record, in words. The codes are written by the
 * Pesapal webhook (app/api/webhooks/pesapal) and lib/billing/apply-payment.
 */
export function paymentResult(status: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case "successful": return { label: "Paid", tone: "success" };
    case "failed": return { label: "Failed", tone: "danger" };
    case "reversed": return { label: "Reversed", tone: "warning" };
    case "cancelled": return { label: "Cancelled", tone: "neutral" };
    case "missing-identifiers": return { label: "No payment number", tone: "neutral" };
    case "merchant-reference-unparseable": return { label: "Reference not recognised", tone: "neutral" };
    case "merchant-reference-mismatch-possible-forgery": return { label: "Reference does not match", tone: "danger" };
    case "organisation-not-found": return { label: "Business not found", tone: "warning" };
    case "exception-during-verification": return { label: "Could not be checked", tone: "warning" };
  }
  if (status.startsWith("amount-mismatch")) return { label: "Wrong amount", tone: "danger" };
  if (status.startsWith("currency-mismatch")) return { label: "Wrong currency", tone: "danger" };
  if (status.startsWith("no-price-configured")) return { label: "Plan has no price", tone: "warning" };
  if (status.startsWith("status-not-actioned")) return { label: "Not finished", tone: "neutral" };
  return { label: "Not applied", tone: "neutral" };
}
