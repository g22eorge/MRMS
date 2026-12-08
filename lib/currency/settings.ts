import { recordAudit } from "@/lib/audit/record";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { setSupplierPaymentMissingRate } from "@/lib/commercial/supplier-payments";
import { isSupportedCurrency, roundMoney, type SupportedCurrency } from "@/lib/currency";
import { postEntriesSkippedForRate, postsAfterRate } from "@/lib/currency/post-after-rate";
import type { Db, TxClient } from "@/lib/prisma";
import { linkRef } from "@/lib/routing/short-ref";

/**
 * An organisation's currencies: the one its books are kept in (home), the
 * others it prices documents in, and the records that carry another currency
 * with no exchange rate.
 *
 * A record in another currency with no rate counts as zero in every total
 * (`toBaseAmount`), so it is listed here to be given one, never guessed.
 */

type AnyDb = Db | TxClient;

/**
 * How many records carry money for this organisation.
 *
 * Every one of them stores its amount in the home currency or against it, with
 * no rate for the home currency itself. Changing the home currency while any
 * exist would relabel them all, so it is refused once this is above zero.
 */
export async function countMoneyRecords(db: AnyDb, orgId: string): Promise<number> {
  const where = { orgId };
  const counts = await Promise.all([
    db.invoice.count({ where }),
    db.payment.count({ where }),
    db.sale.count({ where }),
    db.quotation.count({ where }),
    db.receipt.count({ where }),
    db.creditNote.count({ where }),
    db.refund.count({ where }),
    db.expense.count({ where }),
    db.supplierBill.count({ where }),
    db.supplierPayment.count({ where }),
    db.purchaseOrder.count({ where }),
    db.bankTransaction.count({ where }),
    db.journalEntry.count({ where }),
  ]);
  return counts.reduce((sum, n) => sum + n, 0);
}

export type CurrencySettingsResult =
  | { status: "SAVED"; baseCurrency: SupportedCurrency; supportedCurrencies: SupportedCurrency[]; changed: boolean }
  | { status: "INVALID"; message: string }
  | { status: "HOME_LOCKED"; message: string };

/**
 * Save the home currency and the list of currencies the business uses.
 *
 * The home currency is always part of the list. It can be changed only while
 * the organisation has no money records.
 */
export async function saveCurrencySettings(
  db: Db,
  input: { orgId: string; actorUserId: string; baseCurrency: string; supportedCurrencies: readonly string[] },
): Promise<CurrencySettingsResult> {
  const home = input.baseCurrency.toUpperCase().trim();
  if (!isSupportedCurrency(home)) return { status: "INVALID", message: "Choose a home currency from the list." };

  const others: SupportedCurrency[] = [];
  for (const raw of input.supportedCurrencies) {
    const code = String(raw).toUpperCase().trim();
    if (!code || code === home) continue;
    if (!isSupportedCurrency(code)) return { status: "INVALID", message: `${code} is not a currency this system knows.` };
    if (!others.includes(code)) others.push(code);
  }
  const list: SupportedCurrency[] = [home, ...others];

  return db.$transaction(async (tx) => {
    const org = await tx.organization.findUnique({
      where: { id: input.orgId },
      select: { baseCurrency: true, supportedCurrencies: true },
    });
    if (!org) return { status: "INVALID", message: "This business could not be found." } as const;

    const before = { baseCurrency: org.baseCurrency, supportedCurrencies: org.supportedCurrencies };
    const after = { baseCurrency: home, supportedCurrencies: list.join(",") };

    if (before.baseCurrency.toUpperCase() !== home && (await countMoneyRecords(tx, input.orgId)) > 0) {
      return {
        status: "HOME_LOCKED",
        message: "The home currency cannot be changed here once invoices, sales, payments or expenses exist. Ask the platform owner.",
      } as const;
    }

    const changed = before.baseCurrency !== after.baseCurrency || before.supportedCurrencies !== after.supportedCurrencies;
    if (changed) {
      await tx.organization.update({ where: { id: input.orgId }, data: after });
      await recordAudit(
        {
          orgId: input.orgId,
          actorUserId: input.actorUserId,
          entityType: "Organization",
          entityId: input.orgId,
          action: "CURRENCY_SETTINGS_CHANGED",
          summary: `Home currency ${after.baseCurrency}; currencies in use ${after.supportedCurrencies}`,
          before,
          after,
        },
        tx,
      );
    }
    return { status: "SAVED", baseCurrency: home, supportedCurrencies: list, changed } as const;
  });
}

export const RATE_RECORD_KINDS = [
  "invoice",
  "quotation",
  "sale",
  "payment",
  "receipt",
  "creditNote",
  "refund",
  "expense",
  "supplierBill",
  "supplierPayment",
  "bankTransaction",
] as const;

export type RateRecordKind = (typeof RATE_RECORD_KINDS)[number];

export function isRateRecordKind(value: string): value is RateRecordKind {
  return (RATE_RECORD_KINDS as readonly string[]).includes(value);
}

const KIND_LABEL: Record<RateRecordKind, string> = {
  invoice: "Invoice",
  quotation: "Quotation",
  sale: "Sale",
  payment: "Payment received",
  receipt: "Receipt",
  creditNote: "Credit note",
  refund: "Refund",
  expense: "Expense",
  supplierBill: "Supplier bill",
  supplierPayment: "Payment to supplier",
  bankTransaction: "Bank transaction",
};

export function rateRecordKindLabel(kind: RateRecordKind) {
  return KIND_LABEL[kind];
}

export type RecordNeedingRate = {
  kind: RateRecordKind;
  id: string;
  /** The record's number, or a few words naming it when it has none. */
  name: string;
  date: Date;
  amount: number;
  currency: string;
  href: string | null;
};

/** At most this many per kind are listed; `total` still counts them all. */
const LIST_LIMIT = 50;

/**
 * Every record in another currency with no exchange rate, newest first.
 *
 * Void invoices, sales and quotations and voided receipts are left out: they
 * count in no total, so a rate on them changes nothing. A payment to a
 * supplier with no rate of its own was converted with its bill's rate when it
 * was recorded (lib/commercial/supplier-payments), so it is listed only when
 * its bill has no rate either: then nothing converted it at all.
 */
export async function listRecordsNeedingRate(
  db: AnyDb,
  orgId: string,
  baseCurrency: string,
): Promise<{ records: RecordNeedingRate[]; total: number }> {
  const missing = { orgId, currency: { not: baseCurrency }, exchangeRateToBase: null };
  const take = LIST_LIMIT;
  const invoiceWhere = { ...missing, status: { not: "VOID" as const } };
  const quotationWhere = { ...missing, status: { not: "VOID" as const } };
  const saleWhere = { ...missing, status: { not: "VOID" as const } };
  const receiptWhere = { ...missing, voidedAt: null };
  const supplierPaymentWhere = { ...missing, bill: { exchangeRateToBase: null } };

  const [invoices, quotations, sales, payments, receipts, creditNotes, refunds, expenses, bills, supplierPayments, bankRows, counts] =
    await Promise.all([
      db.invoice.findMany({ where: invoiceWhere, take, orderBy: { issuedAt: "desc" }, select: { id: true, invoiceNumber: true, issuedAt: true, totalAmount: true, currency: true } }),
      db.quotation.findMany({ where: quotationWhere, take, orderBy: { createdAt: "desc" }, select: { id: true, quoteNumber: true, createdAt: true, totalAmount: true, currency: true } }),
      db.sale.findMany({ where: saleWhere, take, orderBy: { createdAt: "desc" }, select: { id: true, saleNumber: true, createdAt: true, totalAmount: true, currency: true } }),
      db.payment.findMany({
        where: missing,
        take,
        orderBy: { receivedAt: "desc" },
        select: {
          id: true, receivedAt: true, amount: true, currency: true,
          invoice: { select: { id: true, invoiceNumber: true } },
          sale: { select: { id: true, saleNumber: true } },
        },
      }),
      db.receipt.findMany({ where: receiptWhere, take, orderBy: { issuedAt: "desc" }, select: { id: true, receiptNumber: true, issuedAt: true, amount: true, currency: true } }),
      db.creditNote.findMany({ where: missing, take, orderBy: { issuedAt: "desc" }, select: { id: true, creditNoteNumber: true, issuedAt: true, totalAmount: true, currency: true } }),
      db.refund.findMany({ where: missing, take, orderBy: { refundedAt: "desc" }, select: { id: true, refundedAt: true, amount: true, currency: true } }),
      db.expense.findMany({ where: missing, take, orderBy: { createdAt: "desc" }, select: { id: true, expenseNumber: true, description: true, createdAt: true, amount: true, currency: true } }),
      db.supplierBill.findMany({ where: missing, take, orderBy: { issuedAt: "desc" }, select: { id: true, billNumber: true, issuedAt: true, totalAmount: true, currency: true } }),
      db.supplierPayment.findMany({
        where: supplierPaymentWhere,
        take,
        orderBy: { paidAt: "desc" },
        select: { id: true, paidAt: true, amount: true, currency: true, bill: { select: { id: true, billNumber: true } } },
      }),
      db.bankTransaction.findMany({ where: missing, take, orderBy: { date: "desc" }, select: { id: true, date: true, description: true, amount: true, currency: true } }),
      Promise.all([
        db.invoice.count({ where: invoiceWhere }),
        db.quotation.count({ where: quotationWhere }),
        db.sale.count({ where: saleWhere }),
        db.payment.count({ where: missing }),
        db.receipt.count({ where: receiptWhere }),
        db.creditNote.count({ where: missing }),
        db.refund.count({ where: missing }),
        db.expense.count({ where: missing }),
        db.supplierBill.count({ where: missing }),
        db.supplierPayment.count({ where: supplierPaymentWhere }),
        db.bankTransaction.count({ where: missing }),
      ]),
    ]);

  const records: RecordNeedingRate[] = [
    ...invoices.map((r) => ({ kind: "invoice" as const, id: r.id, name: r.invoiceNumber, date: r.issuedAt, amount: r.totalAmount, currency: r.currency, href: `/documents/invoices/${linkRef(r.invoiceNumber, r.id)}` })),
    ...quotations.map((r) => ({ kind: "quotation" as const, id: r.id, name: r.quoteNumber, date: r.createdAt, amount: r.totalAmount, currency: r.currency, href: `/documents/quotations/${linkRef(r.quoteNumber, r.id)}` })),
    ...sales.map((r) => ({ kind: "sale" as const, id: r.id, name: r.saleNumber, date: r.createdAt, amount: r.totalAmount, currency: r.currency, href: `/pos/${linkRef(r.saleNumber, r.id)}` })),
    ...payments.map((r) => ({
      kind: "payment" as const,
      id: r.id,
      name: r.invoice ? `On ${r.invoice.invoiceNumber}` : r.sale ? `On ${r.sale.saleNumber}` : "Payment",
      date: r.receivedAt,
      amount: r.amount,
      currency: r.currency,
      href: r.invoice
        ? `/documents/invoices/${linkRef(r.invoice.invoiceNumber, r.invoice.id)}`
        : r.sale
          ? `/pos/${linkRef(r.sale.saleNumber, r.sale.id)}`
          : null,
    })),
    ...receipts.map((r) => ({ kind: "receipt" as const, id: r.id, name: r.receiptNumber, date: r.issuedAt, amount: r.amount, currency: r.currency, href: null })),
    ...creditNotes.map((r) => ({ kind: "creditNote" as const, id: r.id, name: r.creditNoteNumber, date: r.issuedAt, amount: r.totalAmount, currency: r.currency, href: null })),
    ...refunds.map((r) => ({ kind: "refund" as const, id: r.id, name: "Refund", date: r.refundedAt, amount: r.amount, currency: r.currency, href: null })),
    ...expenses.map((r) => ({ kind: "expense" as const, id: r.id, name: `${r.expenseNumber}, ${r.description}`, date: r.createdAt, amount: r.amount, currency: r.currency, href: null })),
    ...bills.map((r) => ({ kind: "supplierBill" as const, id: r.id, name: r.billNumber, date: r.issuedAt, amount: r.totalAmount, currency: r.currency, href: `/inventory/supplier-bills/${r.id}` })),
    ...supplierPayments.map((r) => ({ kind: "supplierPayment" as const, id: r.id, name: `On ${r.bill.billNumber}`, date: r.paidAt, amount: r.amount, currency: r.currency, href: `/inventory/supplier-bills/${r.bill.id}` })),
    ...bankRows.map((r) => ({ kind: "bankTransaction" as const, id: r.id, name: r.description, date: r.date, amount: r.amount, currency: r.currency, href: null })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());

  return { records, total: counts.reduce((sum, n) => sum + n, 0) };
}

export type SetRateResult =
  | { status: "SAVED"; kind: RateRecordKind; name: string }
  | { status: "INVALID"; message: string }
  /** Not this organisation's, already has a rate, or is in the home currency. */
  | { status: "NOT_FOUND" };

/**
 * Give one record its exchange rate (home currency units for 1 of its own).
 *
 * Only a record that is in another currency and has no rate is touched, so a
 * rate that was entered when the money moved is never overwritten from here.
 * Paid totals on the invoice or sale it belongs to are worked out again, and
 * the ledger entries skipped for want of the rate are posted now, dated when
 * the money moved (lib/currency/post-after-rate). Ledger entries already
 * posted are left as they are.
 */
export async function setMissingRate(
  db: Db,
  input: { orgId: string; actorUserId: string; baseCurrency: string; kind: string; id: string; rate: unknown },
): Promise<SetRateResult> {
  if (!isRateRecordKind(input.kind) || !input.id) return { status: "NOT_FOUND" };
  const kind = input.kind;
  const rate = Number(String(input.rate ?? "").replace(/,/g, "").trim());
  if (!Number.isFinite(rate) || rate <= 0) {
    return { status: "INVALID", message: "Enter the exchange rate as a number greater than zero." };
  }
  // The column holds six whole digits and six decimals.
  if (rate >= 1_000_000) return { status: "INVALID", message: "That exchange rate is too large." };

  const { orgId, baseCurrency } = input;
  const where = { id: input.id, orgId, currency: { not: baseCurrency }, exchangeRateToBase: null };
  const data = { exchangeRateToBase: rate };

  return db.$transaction(async (tx) => {
    let updated = 0;
    let invoiceId: string | null = null;
    let saleId: string | null = null;

    switch (kind) {
      case "invoice":
        updated = (await tx.invoice.updateMany({ where, data })).count;
        invoiceId = input.id;
        break;
      case "quotation":
        updated = (await tx.quotation.updateMany({ where, data })).count;
        break;
      case "sale":
        updated = (await tx.sale.updateMany({ where, data })).count;
        saleId = input.id;
        break;
      case "payment": {
        updated = (await tx.payment.updateMany({ where, data })).count;
        const row = await tx.payment.findFirst({ where: { id: input.id, orgId }, select: { invoiceId: true, saleId: true } });
        invoiceId = row?.invoiceId ?? null;
        saleId = row?.saleId ?? null;
        break;
      }
      case "receipt":
        updated = (await tx.receipt.updateMany({ where, data })).count;
        break;
      case "creditNote": {
        updated = (await tx.creditNote.updateMany({ where, data })).count;
        const row = await tx.creditNote.findFirst({ where: { id: input.id, orgId }, select: { invoiceId: true, saleId: true } });
        invoiceId = row?.invoiceId ?? null;
        saleId = row?.saleId ?? null;
        break;
      }
      case "refund": {
        updated = (await tx.refund.updateMany({ where, data })).count;
        const row = await tx.refund.findFirst({ where: { id: input.id, orgId }, select: { invoiceId: true, saleId: true } });
        invoiceId = row?.invoiceId ?? null;
        saleId = row?.saleId ?? null;
        break;
      }
      case "expense":
        updated = (await tx.expense.updateMany({ where, data })).count;
        break;
      case "supplierBill":
        updated = (await tx.supplierBill.updateMany({ where, data })).count;
        break;
      case "supplierPayment":
        // Listed only while its bill has no rate either; see listRecordsNeedingRate.
        updated = await setSupplierPaymentMissingRate(tx, { orgId, id: input.id, baseCurrency, rate });
        break;
      case "bankTransaction":
        updated = (await tx.bankTransaction.updateMany({ where, data })).count;
        break;
    }

    if (updated === 0) return { status: "NOT_FOUND" } as const;

    if (invoiceId) {
      // A draft is left a draft: working out its paid state would issue it.
      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, orgId }, select: { status: true } });
      if (invoice && invoice.status !== "DRAFT") {
        await syncInvoicePaymentState(tx, { orgId, invoiceId, baseCurrency, actorUserId: input.actorUserId });
      }
    }
    if (saleId) await syncSalePaymentState(tx, { orgId, saleId });
    if (postsAfterRate(kind)) await postEntriesSkippedForRate(tx, { orgId, baseCurrency, kind, id: input.id });

    await recordAudit(
      {
        orgId,
        actorUserId: input.actorUserId,
        entityType: KIND_LABEL[kind],
        entityId: input.id,
        action: "EXCHANGE_RATE_SET",
        summary: `Exchange rate set to ${rate} ${baseCurrency}`,
        before: { exchangeRateToBase: null },
        after: { exchangeRateToBase: rate },
      },
      tx,
    );
    return { status: "SAVED", kind, name: KIND_LABEL[kind] } as const;
  });
}

/**
 * What a change in the exchange rate gained or lost between a document and the
 * money received on it, in the home currency.
 *
 * An invoice for 100 dollars raised at 3,700 is worth 370,000. Paid later at
 * 3,750 it brings in 375,000: a gain of 5,000. Positive is a gain when money
 * comes in. A payment in a different currency from the document, or either
 * side with no rate, adds nothing: there is no honest figure to give.
 *
 * Shown only. Nothing is posted to the ledger for it.
 */
export function exchangeDifference(
  document: { currency: string | null; exchangeRateToBase: number | null },
  payments: ReadonlyArray<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>,
  baseCurrency: string,
): number {
  const docCurrency = (document.currency || baseCurrency).toUpperCase();
  const docRate = Number(document.exchangeRateToBase);
  if (docCurrency === baseCurrency.toUpperCase() || !(docRate > 0)) return 0;

  let total = 0;
  for (const payment of payments) {
    const rate = Number(payment.exchangeRateToBase);
    if ((payment.currency || baseCurrency).toUpperCase() !== docCurrency || !(rate > 0)) continue;
    total += Number(payment.amount) * (rate - docRate);
  }
  return roundMoney(total, baseCurrency);
}

/**
 * The exchange gain or loss on money received in a period, in the home
 * currency: every payment taken in another currency against an invoice or sale
 * in that same currency, at the difference between the two rates.
 *
 * Money in already counts each payment at its own rate, so this is part of
 * that figure and is shown beside it, never added to it.
 */
export async function periodExchangeDifference(
  db: AnyDb,
  params: { orgId: string; baseCurrency: string; range: { start: Date; end: Date }; branchId?: string | null },
): Promise<number> {
  const { orgId, baseCurrency } = params;
  const payments = await db.payment.findMany({
    where: {
      orgId,
      ...(params.branchId ? { branchId: params.branchId } : {}),
      receivedAt: { gte: params.range.start, lte: params.range.end },
      currency: { not: baseCurrency },
      exchangeRateToBase: { not: null },
    },
    select: {
      amount: true,
      currency: true,
      exchangeRateToBase: true,
      invoice: { select: { currency: true, exchangeRateToBase: true } },
      sale: { select: { currency: true, exchangeRateToBase: true } },
    },
  });
  let total = 0;
  for (const payment of payments) {
    const document = payment.invoice ?? payment.sale;
    if (document) total += exchangeDifference(document, [payment], baseCurrency);
  }
  return roundMoney(total, baseCurrency);
}
