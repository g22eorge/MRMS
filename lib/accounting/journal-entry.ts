import type { JournalEntryStatus, Role } from "@prisma/client";

import { prisma, type Db } from "@/lib/prisma";
import { isSystemEntryReference } from "@/lib/accounting/post";
import { canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { linkRef } from "@/lib/routing/short-ref";

/** The reference a void writes on the entry that reverses it (see voidManualEntry). */
const VOID_PREFIX = "journal-void:";

export type JournalEntryView = {
  id: string;
  entryNumber: string;
  date: Date;
  description: string;
  /** The reference to show: null when there is none or it is one the system wrote (pay:..., refund:...). */
  shownReference: string | null;
  /** True when a payment, refund, expense or payout wrote this entry. */
  isSystemEntry: boolean;
  status: JournalEntryStatus;
  totalAmount: number;
  createdAt: Date;
  postedAt: Date | null;
  createdByName: string | null;
  lines: {
    id: string;
    accountId: string;
    accountCode: string;
    accountName: string;
    debit: number;
    credit: number;
    description: string | null;
  }[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
  /** The entry posted to cancel this one when it was voided. */
  voidedBy: { id: string; entryNumber: string; date: Date } | null;
  /** The entry this one cancels, when it is the reversal of a void. */
  reverses: { id: string; entryNumber: string } | null;
  /** What wrote the entry, for an entry the system wrote and a viewer given. */
  source: EntrySource | null;
};

/**
 * One journal entry of one organisation, for its own page. Every query
 * carries `orgId`, so an entry of another business comes back null.
 */
export async function loadJournalEntry(
  orgId: string,
  id: string,
  viewer: SourceViewer | null = null,
  db: Db = prisma,
): Promise<JournalEntryView | null> {
  if (!orgId || !id) return null;
  const entry = await db.journalEntry.findFirst({
    where: { id, orgId },
    select: {
      id: true,
      entryNumber: true,
      date: true,
      description: true,
      reference: true,
      status: true,
      totalAmount: true,
      createdAt: true,
      postedAt: true,
      createdBy: { select: { name: true } },
      lines: {
        select: {
          id: true,
          accountId: true,
          debit: true,
          credit: true,
          description: true,
          account: { select: { code: true, name: true } },
        },
        // Debits first, as the list shows them.
        orderBy: [{ debit: "desc" }, { id: "asc" }],
      },
    },
  });
  if (!entry) return null;

  const reference = entry.reference?.trim() || null;
  const reversedId = reference?.startsWith(VOID_PREFIX) ? reference.slice(VOID_PREFIX.length) : null;
  const [voidedBy, reverses, source] = await Promise.all([
    entry.status === "VOID"
      ? db.journalEntry.findFirst({
          where: { orgId, reference: `${VOID_PREFIX}${entry.id}` },
          select: { id: true, entryNumber: true, date: true },
        })
      : null,
    reversedId
      ? db.journalEntry.findFirst({ where: { orgId, id: reversedId }, select: { id: true, entryNumber: true } })
      : null,
    viewer ? resolveEntrySource(orgId, reference, viewer, db) : null,
  ]);

  const lines = entry.lines.map((line) => ({
    id: line.id,
    accountId: line.accountId,
    accountCode: line.account.code,
    accountName: line.account.name,
    debit: line.debit,
    credit: line.credit,
    description: line.description?.trim() || null,
  }));
  const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);

  return {
    id: entry.id,
    entryNumber: entry.entryNumber,
    date: entry.date,
    description: entry.description,
    shownReference: reference && !isSystemEntryReference(reference) ? reference : null,
    isSystemEntry: isSystemEntryReference(reference),
    status: entry.status,
    totalAmount: entry.totalAmount,
    createdAt: entry.createdAt,
    postedAt: entry.postedAt,
    createdByName: entry.createdBy?.name ?? null,
    lines,
    totalDebit,
    totalCredit,
    balanced: Math.abs(totalDebit - totalCredit) < 0.01,
    voidedBy: voidedBy ?? null,
    reverses: reverses ?? null,
    source,
  };
}

// ---------------------------------------------------------------------------
// What wrote an entry
// ---------------------------------------------------------------------------

/** Plain words for each reference the system writes (see SYSTEM_REFERENCE in post.ts). */
const SOURCE_WORDS: Record<string, string> = {
  pay: "Payment received",
  wht: "Tax withheld by the client",
  refund: "Refund",
  expense: "Expense paid",
  "expense-owed": "Expense owed",
  expensepay: "Expense payment",
  "supplier-pay": "Supplier payment",
  "supplier-fee": "Supplier payment transfer fee",
  "supplier-refund": "Refund from a supplier",
  "supplier-bill": "Supplier bill",
  "supplier-credit": "Supplier credit note",
  stockbooks: "Stock and money owed at the start",
  cogs: "Cost of goods sold",
  techpay: "Technician payout",
  "journal-void": "Void of an entry",
  bank: "Bank account movement",
};

export type EntrySource = {
  /** What wrote the entry, in words: "Payment received", "Reversal: Refund". */
  label: string;
  /** The record it belongs to, e.g. "Receipt RCT-0012"; null when it cannot be named. */
  record: string | null;
  /** That record's page, only when this person may open it. */
  href: string | null;
};

export type SourceViewer = { id: string; role: Role; branchId?: string | null; permissions?: string[] };

/**
 * The record a system-written entry belongs to, read from its reference
 * (`pay:<paymentId>`, `refund:<refundId>`, ... with `:amend:N`, `:adj:N` or
 * `:reversal` after it). Every lookup carries `orgId`; a link is given only
 * when the viewer passes that page's own rule and branch limit. The raw
 * reference is never returned. Null for an entry written by hand.
 */
export async function resolveEntrySource(
  orgId: string,
  reference: string | null | undefined,
  viewer: SourceViewer,
  db: Db = prisma,
): Promise<EntrySource | null> {
  const ref = reference?.trim();
  if (!orgId || !ref || !isSystemEntryReference(ref)) return null;
  const [kind, id = ""] = ref.split(":");
  const key = kind.toLowerCase();
  const base = SOURCE_WORDS[key] ?? "Written by the system";
  const reversal = ref.endsWith(":reversal");
  const amend = /:amend:\d+/.exec(ref);
  const adjusted = /:adj:\d+/.test(ref);
  const words = `${base}${amend ? ", corrected" : adjusted ? ", adjusted" : ""}`;
  const label = reversal ? `Reversal: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
  const none = { label, record: null, href: null };
  if (!id) return none;

  if (key === "pay") {
    const payment = await db.payment.findFirst({
      where: { id, orgId },
      select: {
        branchId: true,
        createdById: true,
        receipts: { select: { receiptNumber: true }, orderBy: { issuedAt: "desc" }, take: 1 },
        invoice: { select: { invoiceNumber: true } },
        sale: { select: { saleNumber: true } },
      },
    });
    if (!payment) return none;
    const record = payment.receipts[0]?.receiptNumber
      ? `Receipt ${payment.receipts[0].receiptNumber}`
      : payment.invoice?.invoiceNumber
        ? `Payment on invoice ${payment.invoice.invoiceNumber}`
        : payment.sale?.saleNumber
          ? `Payment on sale ${payment.sale.saleNumber}`
          : "Receipt";
    // The receipt page's own rule: who sees receipts, their branch, and sales
    // staff only their own.
    const allowed =
      canOpenPage("/documents/receipts", viewer) &&
      canSeeBranch(viewer, payment.branchId) &&
      (!ownDocumentsOnly(viewer) || payment.createdById === viewer.id);
    return { label, record, href: allowed ? `/documents/receipts/${id}` : null };
  }

  if (key === "wht") {
    const payment = await db.payment.findFirst({
      where: { id, orgId },
      select: { branchId: true, invoice: { select: { id: true, invoiceNumber: true } } },
    });
    if (!payment?.invoice) return none;
    const allowed = canOpenPage("/documents/invoices", viewer) && canSeeBranch(viewer, payment.branchId);
    return {
      label,
      record: `Invoice ${payment.invoice.invoiceNumber}`,
      href: allowed ? `/documents/invoices/${linkRef(payment.invoice.invoiceNumber, payment.invoice.id)}` : null,
    };
  }

  if (key === "refund") {
    const refund = await db.refund.findFirst({ where: { id, orgId }, select: { branchId: true, refundNumber: true } });
    if (!refund) return none;
    const allowed =
      (can.viewFinancials(viewer) || ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(viewer.role)) &&
      canSeeBranch(viewer, refund.branchId);
    return { label, record: refund.refundNumber ? `Refund ${refund.refundNumber}` : "Refund", href: allowed ? `/documents/refunds/${id}` : null };
  }

  if (key === "expense" || key === "expense-owed" || key === "expensepay") {
    const expense =
      key !== "expensepay"
        ? await db.expense.findFirst({ where: { id, orgId }, select: { orgId: true, branchId: true, expenseNumber: true } })
        : (
            await db.expensePayment.findFirst({
              where: { id, orgId },
              select: { expense: { select: { orgId: true, branchId: true, expenseNumber: true } } },
            })
          )?.expense ?? null;
    if (!expense || expense.orgId !== orgId) return none;
    // An expense has no page of its own: the expenses list opens on it by its number.
    const allowed = can.viewFinancials(viewer) && canSeeBranch(viewer, expense.branchId);
    return {
      label,
      record: `Expense ${expense.expenseNumber}`,
      href: allowed ? `/finance/expenses?${new URLSearchParams({ q: expense.expenseNumber }).toString()}` : null,
    };
  }

  if (key === "supplier-pay" || key === "supplier-fee") {
    const payment = await db.supplierPayment.findFirst({
      where: { id, orgId },
      select: { bill: { select: { id: true, orgId: true, branchId: true, billNumber: true } } },
    });
    const bill = payment?.bill;
    if (!bill || bill.orgId !== orgId) return none;
    const record = `Supplier bill ${bill.billNumber}`;
    if (!canSeeBranch(viewer, bill.branchId)) return { label, record, href: null };
    // The bill's page is for those who manage stock; payables lists the bill for the rest.
    if (can.manageInventory(viewer)) return { label, record, href: `/inventory/supplier-bills/${bill.id}` };
    if (canOpenPage("/payables", viewer)) return { label, record, href: "/payables" };
    return { label, record, href: null };
  }

  if (key === "supplier-bill") {
    const bill = await db.supplierBill.findFirst({ where: { id, orgId }, select: { id: true, orgId: true, branchId: true, billNumber: true } });
    if (!bill || bill.orgId !== orgId) return none;
    const record = `Supplier bill ${bill.billNumber}`;
    if (!canSeeBranch(viewer, bill.branchId)) return { label, record, href: null };
    if (can.manageInventory(viewer)) return { label, record, href: `/inventory/supplier-bills/${bill.id}` };
    if (canOpenPage("/payables", viewer)) return { label, record, href: "/payables" };
    return { label, record, href: null };
  }

  if (key === "supplier-credit") {
    const credit = await db.supplierCredit.findFirst({ where: { id, orgId }, select: { id: true, orgId: true, branchId: true, creditNumber: true } });
    if (!credit || credit.orgId !== orgId) return none;
    const record = `Supplier credit ${credit.creditNumber}`;
    if (!canSeeBranch(viewer, credit.branchId) || !can.manageInventory(viewer)) return { label, record, href: null };
    return { label, record, href: `/inventory/supplier-credits/${credit.id}` };
  }

  if (key === "supplier-refund") {
    const use = await db.supplierCreditUse.findFirst({
      where: { id, orgId },
      select: { credit: { select: { id: true, orgId: true, branchId: true, creditNumber: true } } },
    });
    const credit = use?.credit;
    if (!credit || credit.orgId !== orgId) return none;
    const record = `Supplier credit ${credit.creditNumber}`;
    if (!canSeeBranch(viewer, credit.branchId) || !can.manageInventory(viewer)) return { label, record, href: null };
    return { label, record, href: `/inventory/supplier-credits/${credit.id}` };
  }

  if (key === "journal-void") {
    const voided = await db.journalEntry.findFirst({ where: { id, orgId }, select: { id: true, entryNumber: true } });
    if (!voided) return none;
    return { label: `Void of entry ${voided.entryNumber}`, record: `Entry ${voided.entryNumber}`, href: `/finance/journal/${voided.id}` };
  }

  // A technician payout's page is the technician's own; bank movements have none.
  return none;
}
