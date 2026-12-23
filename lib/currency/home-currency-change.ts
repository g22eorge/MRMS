import { recordAudit } from "@/lib/audit/record";
import { isSupportedCurrency, parseSupportedCurrencies, type SupportedCurrency } from "@/lib/currency";
import type { Db, TxClient } from "@/lib/prisma";

/**
 * Changing a business's home currency after it has records. Platform owner
 * only: the caller is checked in the platform action, never here.
 *
 * Nothing is converted. A record that names its own currency (an invoice, a
 * quotation, a purchase order, a supplier bill) keeps that currency and its
 * figures, and from then on is a record in another currency: it counts as
 * nothing in home-currency totals until it is given an exchange rate, and is
 * listed for that on Settings, Currencies.
 *
 * Much of what a business records has no currency of its own and is read as
 * "home currency": the ledger, the paid total on an invoice or sale, a job's
 * price, the cost of goods on a line, a stock movement's cost. An exchange
 * rate is stored as home units for 1 foreign unit. All of those would be read
 * in the new currency with the old figures, so a business that has any of
 * them is refused (`homeCurrencyChangeImpact` counts them). Lifting that
 * needs either a conversion rate or a schema change, which is the owner's
 * decision.
 */

type AnyDb = Db | TxClient;

export type HomeCurrencyBlocker = { key: string; label: string; count: number };

export type HomeCurrencyImpact = {
  /** Records that would be read wrongly. Any one of them refuses the change. */
  blockers: HomeCurrencyBlocker[];
  /** Records that name the present home currency: they keep it and will need an exchange rate. */
  keptInOldCurrency: number;
  /** Figures with no currency of their own that are settings, not history: they will read in the new currency. */
  relabelled: { products: number; salesTargets: number; leads: number };
};

/** Not zero and not empty. */
function nonZero<K extends string>(field: K) {
  return [{ [field]: { gt: 0 } }, { [field]: { lt: 0 } }] as Array<Record<K, { gt: number } | { lt: number }>>;
}

/**
 * What changing the home currency would do to this business's records.
 * Reads only, and only this organisation's rows.
 */
export async function homeCurrencyChangeImpact(db: AnyDb, orgId: string, oldCurrency: string): Promise<HomeCurrencyImpact> {
  const where = { orgId };
  const rated = { orgId, exchangeRateToBase: { not: null } };
  const inOld = { orgId, currency: oldCurrency };

  const [
    ledger,
    moneyMoved,
    expenses,
    paid,
    ratedRecords,
    costLines,
    pricedJobs,
    stockCosts,
    payList,
    kept,
    products,
    salesTargets,
    leads,
  ] = await Promise.all([
    db.journalEntry.count({ where }),
    Promise.all([
      db.payment.count({ where }),
      db.receipt.count({ where }),
      db.refund.count({ where }),
      db.creditNote.count({ where }),
      db.supplierPayment.count({ where }),
      db.bankTransaction.count({ where }),
      db.technicianPayout.count({ where }),
      db.cashierShift.count({ where }),
    ]),
    Promise.all([
      db.expense.count({ where }),
      db.expensePayment.count({ where }),
      db.recurringExpense.count({ where }),
    ]),
    Promise.all([
      db.invoice.count({ where: { orgId, OR: nonZero("paidAmount") } }),
      db.sale.count({ where: { orgId, OR: nonZero("paidAmount") } }),
      db.supplierBill.count({ where: { orgId, OR: nonZero("paidAmount") } }),
    ]),
    Promise.all([
      db.invoice.count({ where: rated }),
      db.quotation.count({ where: rated }),
      db.sale.count({ where: rated }),
      db.purchaseOrder.count({ where: rated }),
      db.supplierBill.count({ where: rated }),
      db.supplierPrice.count({ where: rated }),
      db.recurringInvoice.count({ where: rated }),
    ]),
    Promise.all([
      db.invoiceLine.count({ where: { orgId, OR: nonZero("costAtSale") } }),
      db.saleItem.count({ where: { sale: { orgId }, OR: nonZero("costAtSale") } }),
    ]),
    db.job.count({
      where: { orgId, OR: [...nonZero("clientBill"), ...nonZero("externalTechBill"), ...nonZero("externalTechFee")] },
    }),
    db.partStockTransaction.count({ where: { orgId, OR: nonZero("unitCost") } }),
    db.staffPay.count({ where: { orgId, OR: nonZero("monthlyPay") } }),
    Promise.all([
      db.invoice.count({ where: inOld }),
      db.quotation.count({ where: inOld }),
      db.sale.count({ where: inOld }),
      db.purchaseOrder.count({ where: inOld }),
      db.supplierBill.count({ where: inOld }),
      db.recurringInvoice.count({ where: inOld }),
    ]),
    db.part.count({ where: { orgId, OR: [...nonZero("unitCost"), ...nonZero("sellingPrice")] } }),
    db.salesTarget.count({ where: { orgId, OR: nonZero("targetRevenue") } }),
    db.lead.count({ where: { orgId, OR: nonZero("estimatedValue") } }),
  ]);

  const sum = (counts: number[]) => counts.reduce((total, n) => total + n, 0);
  const all: HomeCurrencyBlocker[] = [
    { key: "ledger", label: "Ledger entries", count: ledger },
    {
      key: "moneyMoved",
      label: "Payments, receipts, refunds, credit notes, supplier payments, bank transactions, technician payouts and till shifts",
      count: sum(moneyMoved),
    },
    { key: "expenses", label: "Expenses and repeating expenses", count: sum(expenses) },
    { key: "paid", label: "Invoices, sales and supplier bills with money paid on them", count: sum(paid) },
    { key: "rated", label: "Records with an exchange rate to the present home currency", count: sum(ratedRecords) },
    { key: "costLines", label: "Invoice and sale lines that carry the cost of the goods", count: sum(costLines) },
    { key: "pricedJobs", label: "Jobs with a price or a technician fee", count: pricedJobs },
    { key: "stockCosts", label: "Stock movements with a cost", count: stockCosts },
    { key: "payList", label: "People with a monthly pay in Salaries", count: payList },
  ];

  return {
    blockers: all.filter((blocker) => blocker.count > 0),
    keptInOldCurrency: sum(kept),
    relabelled: { products, salesTargets, leads },
  };
}

export type ChangeHomeCurrencyResult =
  | { status: "CHANGED"; from: string; to: SupportedCurrency; keptInOldCurrency: number; stamped: number }
  | { status: "INVALID"; message: string }
  | { status: "NOT_FOUND" }
  | { status: "UNCHANGED"; message: string }
  | { status: "NOT_CONFIRMED"; message: string }
  | { status: "BLOCKED"; message: string; blockers: HomeCurrencyBlocker[] };

/**
 * Change one business's home currency. The caller must already be known to be
 * the platform owner.
 *
 * Refused for a currency the system does not know, the currency it already
 * has, a business name typed wrongly, and any business holding a record the
 * change would misread. Otherwise, in one transaction: a record whose currency
 * was left blank (blank reads as "home") is given the old currency by name,
 * the home currency is switched, the old one stays in the list of currencies
 * the business uses, and the change is written to the audit record.
 */
export async function changeHomeCurrency(
  db: Db,
  input: { orgId: string; actorUserId: string; newCurrency: string; confirmName: string },
): Promise<ChangeHomeCurrencyResult> {
  const next = String(input.newCurrency ?? "").toUpperCase().trim();
  if (!isSupportedCurrency(next)) return { status: "INVALID", message: "Choose a currency from the list." };
  if (!input.orgId) return { status: "NOT_FOUND" };
  const { orgId } = input;

  return db.$transaction(async (tx) => {
    const org = await tx.organization.findUnique({
      where: { id: orgId },
      select: { name: true, baseCurrency: true, supportedCurrencies: true },
    });
    if (!org) return { status: "NOT_FOUND" } as const;

    const old = org.baseCurrency.toUpperCase().trim();
    if (old === next) return { status: "UNCHANGED", message: `The home currency is already ${next}.` } as const;

    if (String(input.confirmName ?? "").trim().toLowerCase() !== org.name.trim().toLowerCase()) {
      return { status: "NOT_CONFIRMED", message: "Type the business's name exactly to confirm." } as const;
    }

    const impact = await homeCurrencyChangeImpact(tx, orgId, org.baseCurrency);
    if (impact.blockers.length > 0) {
      return {
        status: "BLOCKED",
        message:
          "The home currency was not changed. This business has records with no currency of their own, which would be read in the new currency with their old figures.",
        blockers: impact.blockers,
      } as const;
    }

    // A blank currency is read as "home". Name the old one before home moves,
    // so the record still says what money it was made in.
    const blank = { orgId, currency: "" };
    const stamp = { currency: org.baseCurrency };
    const stampedCounts = await Promise.all([
      tx.invoice.updateMany({ where: blank, data: stamp }),
      tx.quotation.updateMany({ where: blank, data: stamp }),
      tx.sale.updateMany({ where: blank, data: stamp }),
      tx.purchaseOrder.updateMany({ where: blank, data: stamp }),
      tx.supplierBill.updateMany({ where: blank, data: stamp }),
      tx.supplierPrice.updateMany({ where: blank, data: stamp }),
      tx.recurringInvoice.updateMany({ where: blank, data: stamp }),
      tx.bankAccount.updateMany({ where: blank, data: stamp }),
    ]);
    const stamped = stampedCounts.reduce((total, result) => total + result.count, 0);

    const others = parseSupportedCurrencies(org.supportedCurrencies, old).filter((code) => code !== next && code !== old);
    const list = [next, ...(isSupportedCurrency(old) ? [old] : []), ...others];
    const before = { baseCurrency: org.baseCurrency, supportedCurrencies: org.supportedCurrencies };
    const after = { baseCurrency: next, supportedCurrencies: list.join(",") };

    await tx.organization.update({ where: { id: orgId }, data: after });
    await recordAudit(
      {
        orgId,
        actorUserId: input.actorUserId,
        entityType: "Organization",
        entityId: orgId,
        action: "ORG_HOME_CURRENCY_CHANGED",
        summary: `${org.name}: home currency ${old} to ${next} by the platform owner. Nothing was converted; ${impact.keptInOldCurrency + stamped} record(s) stay in ${old}`,
        before,
        after: { ...after, keptInOldCurrency: impact.keptInOldCurrency + stamped, stamped, relabelled: impact.relabelled },
      },
      tx,
    );

    return { status: "CHANGED", from: old, to: next, keptInOldCurrency: impact.keptInOldCurrency + stamped, stamped } as const;
  });
}
