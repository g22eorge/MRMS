import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import { sumGroupsToBase } from "@/lib/currency";
import { postEntriesSkippedForRate } from "@/lib/currency/post-after-rate";
import { setMissingRate } from "@/lib/currency/settings";
import { loadCashFlow } from "@/lib/finance/statement-figures";
import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

/**
 * Review item T10, the currency leftovers. A money event in another currency
 * with no rate posts nothing to the ledger; setting the rate later posts the
 * entry that was skipped, once, dated when the money moved. An expense payment
 * with no rate no longer posts at face value. An expense in another currency
 * is converted in the totals.
 */
const stamp = Date.now();
const orgId = `org_t10_${stamp}`;
const userId = `user_t10_${stamp}`;
const base = "UGX";
const when = new Date("2026-03-04T10:00:00.000Z");

const entries = (reference: string) =>
  prisma.journalEntry.findMany({ where: { orgId, reference }, select: { totalAmount: true, date: true, status: true } });

const set = (kind: string, id: string, rate: number) =>
  setMissingRate(prisma, { orgId, actorUserId: userId, baseCurrency: base, kind, id, rate });

let seq = 0;
const next = () => `${stamp}-${seq++}`;

async function foreignInvoice(rate: number | null = null) {
  const n = next();
  return prisma.invoice.create({
    data: { orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `INV-T10-${n}`, status: "ISSUED", currency: "USD", exchangeRateToBase: rate, totalAmount: 1000 },
    select: { id: true },
  });
}

/** A payment with its receipt, as createReceiptForPayment leaves it when the rate was missing. */
async function paymentWithReceipt(invoiceId: string, rate: number | null = null) {
  const payment = await prisma.payment.create({
    data: { orgId, branchId: await mainBranch(prisma, orgId), invoiceId, currency: "USD", exchangeRateToBase: rate, amount: 100, method: "CASH", receivedAt: when, createdById: userId },
    select: { id: true },
  });
  await prisma.receipt.create({
    data: { orgId, branchId: await mainBranch(prisma, orgId), receiptNumber: `RCT-T10-${next()}`, paymentId: payment.id, invoiceId, amount: 100, currency: "USD", issuedById: userId, issuedAt: when },
  });
  return payment;
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "T10 Org", slug: orgId, baseCurrency: base, supportedCurrencies: "UGX,USD" } });
  await prisma.user.create({ data: { id: userId, name: "T10", email: `t10-${stamp}@example.test`, orgId, role: "ADMIN" } });
});

afterAll(async () => {
  // Entries first: their author is a Restrict reference to the user.
  await prisma.journalEntry.deleteMany({ where: { orgId } });
  await prisma.bankTransaction.deleteMany({ where: { orgId } });
  await prisma.bankAccount.deleteMany({ where: { orgId } });
  await prisma.receipt.deleteMany({ where: { orgId } });
  await prisma.payment.deleteMany({ where: { orgId } });
  await prisma.refund.deleteMany({ where: { orgId } });
  await prisma.invoice.deleteMany({ where: { orgId } });
  await prisma.expensePayment.deleteMany({ where: { orgId } });
  await prisma.expense.deleteMany({ where: { orgId } });
  await prisma.supplierPayment.deleteMany({ where: { orgId } });
  await prisma.supplierBill.deleteMany({ where: { orgId } });
  await prisma.supplier.deleteMany({ where: { orgId } });
  await prisma.systemAuditEvent.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

describe("setting a missing rate posts the ledger entry that was skipped", () => {
  test("a customer payment: one entry, dated when it was received; a second call posts nothing", async () => {
    const invoice = await foreignInvoice(3700);
    const payment = await paymentWithReceipt(invoice.id);
    expect(await entries(`pay:${payment.id}`)).toHaveLength(0);

    expect((await set("payment", payment.id, 3750)).status).toBe("SAVED");
    const posted = await entries(`pay:${payment.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ totalAmount: 375000, status: "POSTED" });
    expect(posted[0].date.toISOString()).toBe(when.toISOString());

    await prisma.$transaction((tx) => postEntriesSkippedForRate(tx, { orgId, baseCurrency: base, kind: "payment", id: payment.id }));
    expect((await set("payment", payment.id, 3750)).status).toBe("NOT_FOUND");
    expect(await entries(`pay:${payment.id}`)).toHaveLength(1);
  });

  test("an invoice: its payments with no rate of their own post at the invoice's rate", async () => {
    const invoice = await foreignInvoice(null);
    const payment = await paymentWithReceipt(invoice.id);
    expect((await set("invoice", invoice.id, 3600)).status).toBe("SAVED");
    const posted = await entries(`pay:${payment.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(360000);
    await prisma.$transaction((tx) => postEntriesSkippedForRate(tx, { orgId, baseCurrency: base, kind: "invoice", id: invoice.id }));
    expect(await entries(`pay:${payment.id}`)).toHaveLength(1);
  });

  test("a payment whose receipt names no issuer posts nothing, as when it was recorded", async () => {
    const invoice = await foreignInvoice(3700);
    const payment = await prisma.payment.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), invoiceId: invoice.id, currency: "USD", amount: 100, method: "CASH", receivedAt: when },
      select: { id: true },
    });
    await prisma.receipt.create({ data: { orgId, branchId: await mainBranch(prisma, orgId), receiptNumber: `RCT-T10-${next()}`, paymentId: payment.id, invoiceId: invoice.id, amount: 100, currency: "USD" } });
    expect((await set("payment", payment.id, 3700)).status).toBe("SAVED");
    expect(await entries(`pay:${payment.id}`)).toHaveLength(0);
  });

  test("a refund: one entry, dated when it was paid out; a second call posts nothing", async () => {
    const refund = await prisma.refund.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), currency: "USD", amount: 50, method: "CASH", refundedAt: when, createdById: userId },
      select: { id: true },
    });
    expect((await set("refund", refund.id, 3700)).status).toBe("SAVED");
    const posted = await entries(`refund:${refund.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(185000);
    expect(posted[0].date.toISOString()).toBe(when.toISOString());
    await prisma.$transaction((tx) => postEntriesSkippedForRate(tx, { orgId, baseCurrency: base, kind: "refund", id: refund.id }));
    expect(await entries(`refund:${refund.id}`)).toHaveLength(1);
  });

  test("a supplier payment whose bill has no rate either: posted once it has one", async () => {
    const supplier = await prisma.supplier.create({ data: { orgId, name: `T10 Supplier ${stamp}` }, select: { id: true } });
    const bill = await prisma.supplierBill.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), supplierId: supplier.id, billNumber: `SB-T10-${next()}`, currency: "AED", subtotal: 1000, totalAmount: 1000, createdById: userId },
      select: { id: true },
    });
    const payment = await prisma.supplierPayment.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), billId: bill.id, currency: "AED", amount: 100, paidAt: when, createdById: userId },
      select: { id: true },
    });
    expect((await set("supplierPayment", payment.id, 1000)).status).toBe("SAVED");
    const posted = await entries(`supplier-pay:${payment.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(100000);
    expect(posted[0].date.toISOString()).toBe(when.toISOString());
    await prisma.$transaction((tx) => postEntriesSkippedForRate(tx, { orgId, baseCurrency: base, kind: "supplierPayment", id: payment.id }));
    expect(await entries(`supplier-pay:${payment.id}`)).toHaveLength(1);
  });

  test("a supplier bill: its payments that relied on its rate are posted at it", async () => {
    const supplier = await prisma.supplier.create({ data: { orgId, name: `T10 Supplier B ${stamp}` }, select: { id: true } });
    const bill = await prisma.supplierBill.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), supplierId: supplier.id, billNumber: `SB-T10-${next()}`, currency: "AED", subtotal: 1000, totalAmount: 1000, createdById: userId },
      select: { id: true },
    });
    const payment = await prisma.supplierPayment.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), billId: bill.id, currency: "AED", amount: 200, paidAt: when, createdById: userId },
      select: { id: true },
    });
    expect((await set("supplierBill", bill.id, 1000)).status).toBe("SAVED");
    const posted = await entries(`supplier-pay:${payment.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(200000);
  });
});

describe("an expense in another currency", () => {
  test("a payment with no rate posts nothing; setting the rate posts it once, dated when it was paid", async () => {
    const expense = await prisma.expense.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), expenseNumber: `EXP-T10-${next()}`, description: "Software", amount: 100, currency: "USD", category: "OTHER", createdById: userId },
      select: { id: true },
    });
    const paid = await prisma.$transaction((tx) =>
      recordExpensePayment(tx, { orgId, userId, expenseId: expense.id, amount: 100, method: "CASH", paidAt: when }),
    );
    expect(await entries(`expensepay:${paid.paymentId}`)).toHaveLength(0);

    expect((await set("expense", expense.id, 3700)).status).toBe("SAVED");
    const posted = await entries(`expensepay:${paid.paymentId}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(370000);
    expect(posted[0].date.toISOString()).toBe(when.toISOString());
    await prisma.$transaction((tx) => postEntriesSkippedForRate(tx, { orgId, baseCurrency: base, kind: "expense", id: expense.id }));
    expect(await entries(`expensepay:${paid.paymentId}`)).toHaveLength(1);
  });

  test("one recorded as already paid posts its single entry once it has a rate", async () => {
    const expense = await prisma.expense.create({
      data: {
        orgId, branchId: await mainBranch(prisma, orgId), expenseNumber: `EXP-T10-${next()}`, description: "Hosting", amount: 20, paidAmount: 20, currency: "USD",
        category: "OTHER", method: "CARD", paidAt: when, createdById: userId,
      },
      select: { id: true },
    });
    expect((await set("expense", expense.id, 3700)).status).toBe("SAVED");
    const posted = await entries(`expense:${expense.id}`);
    expect(posted).toHaveLength(1);
    expect(posted[0].totalAmount).toBe(74000);
  });

  test("saved with a rate, it converts in the totals; with every row at home the sum is unchanged", async () => {
    const day = new Date("2026-05-10T09:00:00.000Z");
    const make = async (amount: number, currency: string, rate: number | null) =>
      prisma.expense.create({
        data: { orgId, branchId: await mainBranch(prisma, orgId), expenseNumber: `EXP-T10-${next()}`, description: "Totals", amount, paidAmount: amount, currency, exchangeRateToBase: rate, category: "OTHER", paidAt: day, createdById: userId },
      });
    await make(1000, "UGX", null);
    const where = { orgId, paidAt: day };
    const homeOnly = await prisma.expense.aggregate({ where, _sum: { amount: true } });
    const groupsHome = await prisma.expense.groupBy({ by: ["currency", "exchangeRateToBase"], where, _sum: { amount: true } });
    expect(sumGroupsToBase(groupsHome, base)).toBe(homeOnly._sum.amount ?? 0);

    await make(10, "USD", 3700);
    await make(5, "USD", null);
    const groups = await prisma.expense.groupBy({ by: ["currency", "exchangeRateToBase"], where, _sum: { amount: true } });
    // 1,000 at home, 10 dollars at 3,700; the 5 dollars with no rate count as 0.
    expect(sumGroupsToBase(groups, base)).toBe(38000);
  });
});

describe("cash flow", () => {
  test("a supplier payment with no rate of its own counts at its bill's rate", async () => {
    const supplier = await prisma.supplier.create({ data: { orgId, name: `T10 Supplier C ${stamp}` }, select: { id: true } });
    const bill = await prisma.supplierBill.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), supplierId: supplier.id, billNumber: `SB-T10-${next()}`, currency: "AED", exchangeRateToBase: 1000, subtotal: 1000, totalAmount: 1000, createdById: userId },
      select: { id: true },
    });
    const paidAt = new Date("2025-07-15T10:00:00.000Z");
    await prisma.supplierPayment.create({ data: { orgId, branchId: await mainBranch(prisma, orgId), billId: bill.id, currency: "AED", amount: 30, paidAt, createdById: userId } });
    const flow = await loadCashFlow({
      orgId,
      baseCurrency: base,
      period: {
        current: { start: new Date("2025-07-01T00:00:00.000Z"), end: new Date("2025-07-31T23:59:59.000Z") },
        prior: { start: new Date("2025-06-01T00:00:00.000Z"), end: new Date("2025-06-30T23:59:59.000Z") },
      },
    });
    expect(flow.supplierPaymentsTotal).toBe(30000);
  });
});
