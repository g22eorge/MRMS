import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, type OwedDocument } from "@/lib/commercial/amount-owed";
import { invoiceDueDate, paymentTermsDaysFor } from "@/lib/finance/invoice-due";
import { clientDisplayName } from "@/lib/client-name";
import { roundMoney } from "@/lib/currency";
import { candidateInvoiceIds, candidateSaleIds } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";
import { DEFAULT_ZONE, zonedDateKey } from "@/lib/zoned-time";

/**
 * Aged receivables: what each client owes, by how long it has been overdue.
 *
 * The rule (`ageBucket`):
 * - a document is aged by its due date;
 * - one with no due date is aged from the day it was issued;
 * - days are whole calendar days in the business's time zone, as at a date;
 * - due today or later is "not yet due"; then 1 to 30, 31 to 60, 61 to 90 and
 *   over 90 days overdue.
 *
 * What is owed on a document is `documentOwed` (lib/commercial/amount-owed),
 * in the business's home currency, so credit notes and part payments are
 * respected and the figure matches every other screen.
 *
 * Counted: issued invoices, and sales to a named or unnamed customer that are
 * not void and still owe something. A sale has no due date, so it ages from
 * the day it was made. Not counted: drafts, void documents, and finished jobs
 * that were never invoiced.
 */

export const AGE_BUCKETS = ["notDue", "d1to30", "d31to60", "d61to90", "over90"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

export const AGE_BUCKET_LABEL: Record<AgeBucket, string> = {
  notDue: "Not yet due",
  d1to30: "1 to 30 days",
  d31to60: "31 to 60 days",
  d61to90: "61 to 90 days",
  over90: "Over 90 days",
};

const DAY_MS = 86_400_000;

/** Whole calendar days from `from` to `to` in the zone; negative when `from` is later. */
export function calendarDaysBetween(from: Date, to: Date, zone: string = DEFAULT_ZONE): number {
  const utcDay = (at: Date) => {
    const [year, month, day] = zonedDateKey(at, zone).split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utcDay(to) - utcDay(from)) / DAY_MS);
}

/** Days past the due date (loadReceivableDocuments fills it in by lib/finance/invoice-due.ts). Zero or less: not yet due. */
export function daysOverdue(doc: { dueDate?: Date | null; issuedAt: Date }, asAt: Date, zone: string = DEFAULT_ZONE): number {
  return calendarDaysBetween(doc.dueDate ?? doc.issuedAt, asAt, zone);
}

export function ageBucket(doc: { dueDate?: Date | null; issuedAt: Date }, asAt: Date, zone: string = DEFAULT_ZONE): AgeBucket {
  const days = daysOverdue(doc, asAt, zone);
  if (days <= 0) return "notDue";
  if (days <= 30) return "d1to30";
  if (days <= 60) return "d31to60";
  if (days <= 90) return "d61to90";
  return "over90";
}

export type ReceivableDocument = {
  /** Null for a document with no client on it. */
  clientId: string | null;
  clientName: string;
  /** Still owed, in home currency. */
  owed: number;
  dueDate?: Date | null;
  issuedAt: Date;
};

export type AgedRow = { clientId: string | null; client: string; documents: number; total: number } & Record<AgeBucket, number>;

export type AgedReceivables = {
  rows: AgedRow[];
  totals: { documents: number; total: number } & Record<AgeBucket, number>;
};

const emptyBuckets = (): Record<AgeBucket, number> => ({ notDue: 0, d1to30: 0, d31to60: 0, d61to90: 0, over90: 0 });

/** One row per client, largest debt first, and the totals. Documents owing nothing are left out. */
export function ageReceivables(
  documents: readonly ReceivableDocument[],
  asAt: Date,
  options: { zone?: string; currency?: string } = {},
): AgedReceivables {
  const round = (n: number) => roundMoney(n, options.currency ?? "UGX");
  const byClient = new Map<string, AgedRow>();
  for (const doc of documents) {
    if (!(doc.owed > 0)) continue;
    const key = doc.clientId ?? "";
    let row = byClient.get(key);
    if (!row) {
      row = { clientId: doc.clientId, client: doc.clientName, documents: 0, total: 0, ...emptyBuckets() };
      byClient.set(key, row);
    }
    row[ageBucket(doc, asAt, options.zone)] += doc.owed;
    row.total += doc.owed;
    row.documents += 1;
  }
  const rows = [...byClient.values()]
    .map((row) => {
      const rounded = { ...row, total: round(row.total) };
      for (const bucket of AGE_BUCKETS) rounded[bucket] = round(row[bucket]);
      return rounded;
    })
    .sort((a, b) => b.total - a.total || a.client.localeCompare(b.client));
  const totals = { documents: 0, total: 0, ...emptyBuckets() };
  for (const row of rows) {
    totals.documents += row.documents;
    totals.total += row.total;
    for (const bucket of AGE_BUCKETS) totals[bucket] += row[bucket];
  }
  totals.total = round(totals.total);
  for (const bucket of AGE_BUCKETS) totals[bucket] = round(totals[bucket]);
  return { rows, totals };
}

const NO_CLIENT = "No client on the document";

const OWED_SELECT = {
  totalAmount: true,
  paidAmount: true,
  currency: true,
  exchangeRateToBase: true,
  creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
  clientId: true,
  client: { select: { fullName: true, organization: true } },
} as const;

/** Every document that still owes something, with what it owes in home currency. */
export async function loadReceivableDocuments(params: {
  orgId: string;
  baseCurrency: string;
  /** Only this branch's invoices and sales (ADR-012); leave out for the whole business. */
  branchId?: string | null;
  /** Only this client's. */
  clientId?: string;
  /** Leave this document out: the one being changed. */
  except?: { invoiceId?: string; saleId?: string };
}): Promise<ReceivableDocument[]> {
  const { orgId, baseCurrency, except } = params;
  const branch = {
    ...(params.branchId ? { branchId: params.branchId } : {}),
    ...(params.clientId ? { clientId: params.clientId } : {}),
  };
  // The one rule for what is owed (lib/finance/reconciliation.ts).
  const [invoiceIds, saleIds] = await Promise.all([candidateInvoiceIds({ orgId, baseCurrency }), candidateSaleIds({ orgId, baseCurrency })]);
  if (except) {
    const drop = (ids: string[], id?: string) => { const at = id ? ids.indexOf(id) : -1; if (at >= 0) ids.splice(at, 1); };
    drop(invoiceIds, except.invoiceId);
    drop(saleIds, except.saleId);
  }
  const [invoices, sales] = await Promise.all([
    invoiceIds.length
      ? prisma.invoice.findMany({ where: { orgId, ...branch, id: { in: invoiceIds } }, select: { ...OWED_SELECT, dueDate: true, issuedAt: true } })
      : Promise.resolve([]),
    saleIds.length
      ? prisma.sale.findMany({ where: { orgId, ...branch, id: { in: saleIds } }, select: { ...OWED_SELECT, createdAt: true } })
      : Promise.resolve([]),
  ]);
  const owedOn = (doc: OwedDocument) => documentOwed(doc, baseCurrency).base.owed;
  // The one due-date rule (AK2a): a document with no due date is due the
  // business's days to pay after it was issued. A sale on credit has none.
  const termsDays = await paymentTermsDaysFor(orgId);
  const due = (doc: { dueDate?: Date | null; issuedAt: Date }) => invoiceDueDate(doc, termsDays);
  const nameOf = (client: { fullName: string; organization: string | null } | null) =>
    client ? clientDisplayName(client, NO_CLIENT) : NO_CLIENT;
  return [
    ...invoices.map((i) => ({ clientId: i.clientId, clientName: nameOf(i.client), owed: owedOn(i), dueDate: due(i), issuedAt: i.issuedAt })),
    ...sales.map((s) => ({ clientId: s.clientId, clientName: nameOf(s.client), owed: owedOn(s), dueDate: due({ issuedAt: s.createdAt }), issuedAt: s.createdAt })),
  ].filter((doc) => doc.owed > 0);
}

export async function loadAgedReceivables(params: {
  orgId: string;
  baseCurrency: string;
  zone?: string;
  asAt?: Date;
  /** Only this branch's invoices and sales (ADR-012). */
  branchId?: string | null;
}): Promise<AgedReceivables> {
  const documents = await loadReceivableDocuments(params);
  return ageReceivables(documents, params.asAt ?? new Date(), { zone: params.zone, currency: params.baseCurrency });
}

/** What each client still owes, in home currency: the Total of their aged receivables row. */
export async function loadOwedByClient(params: { orgId: string; baseCurrency: string }): Promise<Map<string, number>> {
  const owed = new Map<string, number>();
  for (const doc of await loadReceivableDocuments(params)) {
    if (doc.clientId) owed.set(doc.clientId, (owed.get(doc.clientId) ?? 0) + doc.owed);
  }
  for (const [id, amount] of owed) owed.set(id, roundMoney(amount, params.baseCurrency));
  return owed;
}
