import type { SupplierBillStatus } from "@prisma/client";

/**
 * Which supplier bills are money. A draft is a bill still being typed in: it is
 * not owed, not payable, not overdue and not in the VAT return until it is
 * posted. A cancelled bill is none of those either.
 */
export const OWED_BILL_STATUSES: SupplierBillStatus[] = ["POSTED", "PART_PAID"];
export const BOOKED_BILL_STATUSES: SupplierBillStatus[] = ["POSTED", "PART_PAID", "PAID"];

/** A bill can be changed until money has been paid on it. */
export function billEditable(bill: { status: SupplierBillStatus; paidAmount: number }): boolean {
  return (bill.status === "DRAFT" || bill.status === "POSTED") && bill.paidAmount === 0;
}

export function billStatusLabel(status: SupplierBillStatus): string {
  switch (status) {
    case "DRAFT": return "Draft";
    case "POSTED": return "To pay";
    case "PART_PAID": return "Part paid";
    case "PAID": return "Paid";
    case "CANCELLED": return "Cancelled";
  }
}
