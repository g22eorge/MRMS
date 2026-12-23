import { rowToBase } from "@/lib/currency";
import { BOOKED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { prisma } from "@/lib/prisma";
import { loadExpenseEvents } from "@/lib/finance/expense-events";

/**
 * The VAT report's figures, in base currency (issue #29).
 *
 * Output VAT is cash basis: the tax stored on sales and invoices paid in the
 * period. A sale later returned in part or in full still counts in the period
 * it was paid; what was given back comes off through its credit notes, in the
 * period each was issued. A credit note carries no tax of its own, so its VAT
 * is the same share of its value as the tax is of its parent document.
 * Purchases are by bill issue date.
 *
 * An invoice counts once it is settled in full, and its credit notes count
 * only then too, so a part-paid invoice and the credit notes on it are both
 * left out until it is settled: the two sides never disagree.
 */

type Money = { currency: string | null; exchangeRateToBase: number | null };

export type VatSaleRow = Money & { totalAmount: number; vatAmount: number };
export type VatInvoiceRow = Money & { totalAmount: number; lines: { taxAmount: number }[] };
export type VatCreditRow = Money & {
  totalAmount: number;
  /** The paid sale or invoice it credits. */
  parent: Money & { totalAmount: number; vatAmount: number };
};
export type VatBillRow = Money & { subtotal: number; taxAmount: number };

export type VatFigures = {
  pos: { gross: number; vat: number };
  invoices: { gross: number; vat: number };
  /** Credit notes issued in the period; taken off the output side. */
  credits: { gross: number; vat: number; count: number };
  output: { gross: number; vat: number; net: number };
  purchases: { net: number; vat: number };
  netPayable: number;
};

export function vatFigures(
  rows: { sales: VatSaleRow[]; invoices: VatInvoiceRow[]; credits: VatCreditRow[]; bills: VatBillRow[] },
  baseCurrency: string,
): VatFigures {
  const base = (amount: number, row: Money) =>
    rowToBase({ amount, currency: row.currency, exchangeRateToBase: row.exchangeRateToBase }, baseCurrency);

  const pos = { gross: 0, vat: 0 };
  for (const sale of rows.sales) {
    pos.gross += base(sale.totalAmount, sale);
    pos.vat += base(sale.vatAmount, sale);
  }
  const invoices = { gross: 0, vat: 0 };
  for (const invoice of rows.invoices) {
    invoices.gross += base(invoice.totalAmount, invoice);
    invoices.vat += base(invoice.lines.reduce((sum, line) => sum + line.taxAmount, 0), invoice);
  }
  const credits = { gross: 0, vat: 0, count: 0 };
  for (const credit of rows.credits) {
    // A credit note with no rate of its own was written at its parent's.
    const at: Money = credit.exchangeRateToBase != null ? credit : { currency: credit.currency ?? credit.parent.currency, exchangeRateToBase: credit.parent.exchangeRateToBase };
    const share = credit.parent.totalAmount > 0 ? credit.parent.vatAmount / credit.parent.totalAmount : 0;
    credits.gross += base(credit.totalAmount, at);
    credits.vat += base(credit.totalAmount * share, at);
    credits.count += 1;
  }
  const purchases = { net: 0, vat: 0 };
  for (const bill of rows.bills) {
    purchases.net += base(bill.subtotal, bill);
    purchases.vat += base(bill.taxAmount, bill);
  }

  const gross = pos.gross + invoices.gross - credits.gross;
  const vat = pos.vat + invoices.vat - credits.vat;
  return {
    pos,
    invoices,
    credits,
    output: { gross, vat, net: gross - vat },
    purchases,
    netPayable: vat - purchases.vat,
  };
}

/**
 * Sales that were paid, whatever happened afterwards: a return or a void
 * gives its VAT back through its credit note in the period of the return or
 * void, and never takes it out of the period it was reported in (finding 99).
 * Dated by when the sale was first paid in full (`costOfGoodsAt`, never
 * cleared), since a refund clears `paidAt`.
 */
const PAID_SALE_STATUSES = ["PAID", "PARTIALLY_RETURNED", "RETURNED", "VOID"] as const;

/** `branchId` limits every document to one branch (ADR-012, finding 98); leave it out for the whole business. */
export async function loadVatFigures(params: { orgId: string; baseCurrency: string; from: Date; to: Date; branchId?: string | null }): Promise<VatFigures> {
  const { orgId, baseCurrency, from, to } = params;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const window = { gte: from, lte: to };
  const money = { currency: true, exchangeRateToBase: true } as const;
  const [sales, invoices, creditNotes, bills, supplierCredits] = await Promise.all([
    prisma.sale.findMany({
      where: { orgId, ...branch, status: { in: [...PAID_SALE_STATUSES] }, costOfGoodsAt: window },
      select: { ...money, totalAmount: true, vatAmount: true },
    }),
    prisma.invoice.findMany({
      where: { orgId, ...branch, status: "PAID", paidAt: window },
      select: { ...money, totalAmount: true, lines: { select: { taxAmount: true } } },
    }),
    prisma.creditNote.findMany({
      where: {
        orgId,
        ...branch,
        issuedAt: window,
        OR: [
          { sale: { status: { in: [...PAID_SALE_STATUSES] }, costOfGoodsAt: { not: null } } },
          { invoice: { status: "PAID" } },
        ],
      },
      select: {
        ...money,
        totalAmount: true,
        sale: { select: { ...money, totalAmount: true, vatAmount: true } },
        invoice: { select: { ...money, totalAmount: true, lines: { select: { taxAmount: true } } } },
      },
    }),
    prisma.supplierBill.findMany({
      where: { orgId, ...branch, status: { in: BOOKED_BILL_STATUSES }, issuedAt: window },
      select: { ...money, subtotal: true, taxAmount: true },
    }),
    // A supplier's credit note takes back purchase VAT in the month it is dated.
    prisma.supplierCredit.findMany({
      where: { orgId, ...branch, issuedAt: window },
      select: { ...money, subtotal: true, taxAmount: true },
    }),
  ]);

  const credits: VatCreditRow[] = [];
  for (const note of creditNotes) {
    const parent = note.sale
      ? note.sale
      : note.invoice
        ? { ...note.invoice, vatAmount: note.invoice.lines.reduce((sum, line) => sum + line.taxAmount, 0) }
        : null;
    if (parent) credits.push({ currency: note.currency, exchangeRateToBase: note.exchangeRateToBase, totalAmount: note.totalAmount, parent });
  }
  const purchaseRows = [
    ...bills,
    ...supplierCredits.map((credit) => ({ ...credit, subtotal: -credit.subtotal, taxAmount: -credit.taxAmount })),
  ];
  // VAT on expenses, as the ledger claims it: when booked as owed, or with
  // each payment before the stock books start. Already in base currency.
  const expenseVat = await loadExpenseEvents(orgId, baseCurrency, { start: from, end: to }, params.branchId);
  for (const e of expenseVat) {
    if (e.tax !== 0) purchaseRows.push({ currency: baseCurrency, exchangeRateToBase: null, subtotal: e.cost, taxAmount: e.tax });
  }
  return vatFigures({ sales, invoices, credits, bills: purchaseRows }, baseCurrency);
}
