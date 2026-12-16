import { formatMoney } from "@/lib/currency";
import { DATABASE_ID, PAGE_LIKE, shortNumber } from "@/lib/routing/short-ref";

type BillLike = {
  status: string;
  totalAmount: number;
  paidAmount: number;
  currency?: string | null;
  dueAt: Date | null;
};

/** The second line under a bill in a supplier's history. A cancelled bill owes nothing. */
export function billHistoryLine(bill: BillLike, fmt: (d: Date | null) => string): string {
  if (bill.status === "CANCELLED") return "Cancelled";
  const owed = Math.max(0, bill.totalAmount - bill.paidAmount);
  if (owed <= 0) return "Paid";
  const due = bill.dueAt ? `due ${fmt(bill.dueAt)}, ` : "";
  return `${due}${formatMoney(owed, bill.currency ?? undefined)} still to pay`;
}


type MovementLike = {
  sourceType: string | null;
  sourceId: string | null;
  jobId: string | null;
  saleId: string | null;
  reason: string | null;
};

/** Where a stock movement came from, as a link, when the movement says. */
export function movementHref(t: MovementLike): string | null {
  if (t.sourceType === "GRN" && t.sourceId) return `/inventory/goods-received/${t.sourceId}`;
  if (t.sourceType === "STOCK_COUNT" && t.sourceId) return `/inventory/stock-counts/${t.sourceId}`;
  if (t.jobId) return `/jobs/${t.jobId}`;
  if (t.saleId) return `/pos/${t.saleId}`;
  const invoice = /^Invoice ([^\s:]+):/.exec(t.reason ?? "");
  if (invoice) {
    const ref = shortNumber(invoice[1], null);
    if (ref && !DATABASE_ID.test(ref) && !PAGE_LIKE.test(ref)) return `/documents/invoices/${ref}`;
  }
  return null;
}
