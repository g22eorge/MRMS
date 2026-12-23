/**
 * Stock and supplier bills in the books (ADR-014): from the start day a bill
 * is stock, VAT and money owed; a payment clears money owed; cost of goods
 * sold reaches the ledger by day, the same figure as the profit headline.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { postJournalEntry } from "@/lib/accounting/post";
import { syncCostOfSalesBooks } from "@/lib/accounting/cost-of-sales-books";
import { bookSupplierBill, openStockBooks, stockBooksStartChoices } from "@/lib/accounting/stock-books";
import { recordSupplierPayment } from "@/lib/commercial/supplier-payments";
import { loadPeriodFigures } from "@/lib/finance/period-figures";
import { issueSupplierCredit, recordSupplierRefund } from "@/lib/procurement/supplier-credits";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let n = 0;
const uniq = () => `${Date.now()}-${n++}`;

beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(teardownTestDb);

async function business(slug: string, books: { from: Date | null; opened: boolean }) {
  const org = await createOrg(db, slug);
  await db.organization.update({
    where: { id: org.id },
    data: { stockBooksFrom: books.from, stockBooksOpenedAt: books.opened ? new Date() : null },
  });
  const userId = (await createUser(db, org.id, { role: "ADMIN" })).id;
  const branchId = await mainBranch(db, org.id);
  const supplierId = (await db.supplier.create({ data: { orgId: org.id, name: "Supplier" } })).id;
  return { orgId: org.id, userId, branchId, supplierId };
}

type Biz = Awaited<ReturnType<typeof business>>;

function bill(b: Biz, opts: { subtotal: number; tax?: number; currency?: string; rate?: number; issuedAt?: Date; status?: "POSTED" | "DRAFT" }) {
  const tax = opts.tax ?? 0;
  return db.supplierBill.create({
    data: {
      orgId: b.orgId, branchId: b.branchId, supplierId: b.supplierId, createdById: b.userId,
      billNumber: `BILL-SB-${uniq()}`, status: opts.status ?? "POSTED", currency: opts.currency ?? "UGX",
      exchangeRateToBase: opts.rate ?? null, subtotal: opts.subtotal, taxAmount: tax, totalAmount: opts.subtotal + tax,
      ...(opts.issuedAt ? { issuedAt: opts.issuedAt } : {}),
    },
    select: { id: true },
  });
}

/** Net debit by account code over the entries whose reference starts with `prefix`. */
async function net(orgId: string, prefix: string): Promise<Record<string, number>> {
  const lines = await db.journalLine.findMany({
    where: { journalEntry: { orgId, reference: { startsWith: prefix } } },
    select: { debit: true, credit: true, account: { select: { code: true } } },
  });
  const out: Record<string, number> = {};
  for (const l of lines) out[l.account.code] = (out[l.account.code] ?? 0) + l.debit - l.credit;
  for (const k of Object.keys(out)) if (Math.abs(out[k]) < 0.005) delete out[k];
  return out;
}

describe("before the stock books start", () => {
  test("a supplier payment is still cost of sales when paid", async () => {
    const b = await business("sb-cash", { from: null, opened: false });
    const { id } = await bill(b, { subtotal: 500 });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    expect(await net(b.orgId, "supplier-bill:")).toEqual({});
    const paid = await db.$transaction((tx) => recordSupplierPayment(tx, { orgId: b.orgId, userId: b.userId, billId: id, amount: 500, baseCurrency: "UGX", method: "CASH" }));
    if (paid.status !== "RECORDED") throw new Error(paid.status);
    expect(await net(b.orgId, "supplier-pay:")).toEqual({ "5000": 500, "1010": -500 });
  });
});

describe("once the stock books have started", () => {
  let b: Biz;
  beforeAll(async () => {
    b = await business("sb-on", { from: new Date("2026-01-01T00:00:00+03:00"), opened: true });
  });

  test("a bill is stock before tax, VAT, and money owed; booking it again changes nothing", async () => {
    const { id } = await bill(b, { subtotal: 1000, tax: 180 });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    expect(await net(b.orgId, `supplier-bill:${id}`)).toEqual({ "1200": 1000, "2100": 180, "2000": -1180 });
    expect(await db.journalEntry.count({ where: { orgId: b.orgId, reference: { startsWith: `supplier-bill:${id}` } } })).toBe(1);
  });

  test("a changed bill replaces its entry; a cancelled one takes it out", async () => {
    const { id } = await bill(b, { subtotal: 1000, tax: 180 });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    await db.supplierBill.update({ where: { id }, data: { subtotal: 2000, taxAmount: 360, totalAmount: 2360 } });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id, replace: true });
    expect(await net(b.orgId, `supplier-bill:${id}`)).toEqual({ "1200": 2000, "2100": 360, "2000": -2360 });
    await db.supplierBill.update({ where: { id }, data: { status: "CANCELLED" } });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id, replace: true });
    expect(await net(b.orgId, `supplier-bill:${id}`)).toEqual({});
  });

  test("a draft posts nothing until it is posted", async () => {
    const { id } = await bill(b, { subtotal: 400, status: "DRAFT" });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    expect(await net(b.orgId, `supplier-bill:${id}`)).toEqual({});
  });

  test("a payment clears money owed instead of counting as cost", async () => {
    const { id } = await bill(b, { subtotal: 1000 });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    const paid = await db.$transaction((tx) => recordSupplierPayment(tx, { orgId: b.orgId, userId: b.userId, billId: id, amount: 1000, baseCurrency: "UGX", method: "CASH" }));
    if (paid.status !== "RECORDED") throw new Error(paid.status);
    expect(await net(b.orgId, `supplier-pay:${paid.paymentId}`)).toEqual({ "2000": 1000, "1010": -1000 });
  });

  test("in another currency, the debt clears at the bill's rate and the rate difference goes to stock", async () => {
    const { id } = await bill(b, { subtotal: 100, currency: "USD", rate: 3700 });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: id });
    expect(await net(b.orgId, `supplier-bill:${id}`)).toEqual({ "1200": 370000, "2000": -370000 });
    const paid = await db.$transaction((tx) => recordSupplierPayment(tx, {
      orgId: b.orgId, userId: b.userId, billId: id, amount: 100, baseCurrency: "UGX", method: "BANK_TRANSFER", baseAmountSent: 380000,
    }));
    if (paid.status !== "RECORDED") throw new Error(paid.status);
    expect(await net(b.orgId, `supplier-pay:${paid.paymentId}`)).toEqual({ "2000": 370000, "1200": 10000, "1030": -380000 });
  });

  test("a credit note lowers money owed and VAT; a refund on it clears money owed", async () => {
    const credit = await db.$transaction((tx) => issueSupplierCredit(tx, {
      orgId: b.orgId, userId: b.userId, branchId: b.branchId, creditNumber: `SCN-SB-${uniq()}`, supplierId: b.supplierId,
      billId: null, supplierRef: null, currency: "UGX", exchangeRateToBase: null, taxAmount: 18, reason: "discount",
      issuedAt: new Date(), lines: [{ description: "Discount", quantity: 1, unitCost: 100 }],
    }));
    expect(await net(b.orgId, `supplier-credit:${credit.id}`)).toEqual({ "2000": 118, "5000": -100, "2100": -18 });
    const refund = await db.$transaction((tx) => recordSupplierRefund(tx, {
      orgId: b.orgId, userId: b.userId, creditId: credit.id, amount: 118, baseCurrency: "UGX", method: "CASH", reference: null,
    }));
    expect(await net(b.orgId, `supplier-refund:${refund.id}`)).toEqual({ "1010": 118, "2000": -118 });
  });
});

describe("the opening entry", () => {
  test("brings stock and money owed to where they stood on the start day, once", async () => {
    const from = new Date("2026-11-01T00:00:00+03:00");
    const b = await business("sb-open", { from, opened: false });
    // Owed before the start: 1,000 less 300 paid before it; a later payment does not count.
    const { id } = await bill(b, { subtotal: 1000, issuedAt: new Date("2026-10-15T09:00:00Z") });
    const pay = (amount: number, paidAt: Date) => db.supplierPayment.create({
      data: { orgId: b.orgId, branchId: b.branchId, billId: id, currency: "UGX", amount, method: "CASH", paidAt, createdById: b.userId },
    });
    await pay(300, new Date("2026-10-20T09:00:00Z"));
    await pay(200, new Date("2026-11-03T09:00:00Z"));
    await db.supplierBill.update({ where: { id }, data: { paidAmount: 500, status: "PART_PAID" } });
    // Spare credit before the start is owed the other way.
    await db.supplierCredit.create({
      data: {
        orgId: b.orgId, branchId: b.branchId, creditNumber: `SCN-OP-${uniq()}`, supplierId: b.supplierId, currency: "UGX",
        subtotal: 100, totalAmount: 100, issuedAt: new Date("2026-10-18T09:00:00Z"), createdById: b.userId,
      },
    });
    // Stock on hand 5 x 40, of which 150 was entered as a starting position.
    await db.part.create({ data: { orgId: b.orgId, sku: `SB-${uniq()}`, name: "Screen", qtyOnHand: 5, unitCost: 40 } as never });
    await db.$transaction((tx) => postJournalEntry(tx, {
      orgId: b.orgId, userId: b.userId, date: new Date("2026-09-01T09:00:00Z"), description: "Starting stock", reference: "opening:1200",
      lines: [{ code: "1200", debit: 150 }, { code: "3000", credit: 150 }],
    }));

    const now = new Date("2026-11-01T06:00:00Z");
    expect(await db.$transaction((tx) => openStockBooks(tx, { orgId: b.orgId, userId: b.userId, now }))).toBe(true);
    expect(await net(b.orgId, "stockbooks:opening")).toEqual({ "1200": 50, "2000": -600, "3000": 550 });
    expect(await db.$transaction((tx) => openStockBooks(tx, { orgId: b.orgId, userId: b.userId, now }))).toBe(false);
  });

  test("waits for the start day", async () => {
    const b = await business("sb-wait", { from: new Date("2027-03-01T00:00:00+03:00"), opened: false });
    expect(await db.$transaction((tx) => openStockBooks(tx, { orgId: b.orgId, userId: b.userId, now: new Date("2027-02-20T09:00:00Z") }))).toBe(false);
  });
});

describe("cost of goods sold, by day", () => {
  test("is posted once a day, follows a change, and agrees with the profit headline", async () => {
    const from = new Date("2026-11-01T00:00:00+03:00");
    const b = await business("sb-cogs", { from, opened: true });
    const part = await db.part.create({ data: { orgId: b.orgId, sku: `SB-${uniq()}`, name: "Battery", qtyOnHand: 0, unitCost: 50 } as never });
    const sale = await db.sale.create({
      data: {
        orgId: b.orgId, branchId: b.branchId, saleNumber: `S-SB-${uniq()}`, status: "PAID", subtotal: 300, totalAmount: 300,
        createdById: b.userId, costOfGoodsAt: new Date("2026-11-05T09:00:00Z"),
        items: { create: [{ partId: part.id, description: "Battery", quantity: 2, unitPrice: 150, lineTotal: 300, costAtSale: 50 }] },
      } as never,
      select: { id: true },
    });
    const now = new Date("2026-11-10T07:00:00Z");

    const first = await syncCostOfSalesBooks(b.orgId, now);
    expect(first.posted).toBe(1);
    expect(await net(b.orgId, "cogs:2026-11-05")).toEqual({ "5000": 100, "1200": -100 });
    expect((await syncCostOfSalesBooks(b.orgId, now)).posted).toBe(0);

    await db.saleItem.updateMany({ where: { saleId: sale.id }, data: { costAtSale: 60 } });
    expect((await syncCostOfSalesBooks(b.orgId, now)).posted).toBe(1);
    expect(await net(b.orgId, "cogs:2026-11-05")).toEqual({ "5000": 120, "1200": -120 });

    const figures = await loadPeriodFigures({ orgId: b.orgId, baseCurrency: "UGX", range: { start: from, end: new Date("2026-11-09T23:59:59+03:00") } });
    expect(figures.costOfGoods).toBe(120);

    // A day in closed books is left as it is.
    await db.organization.update({ where: { id: b.orgId }, data: { booksLockedThrough: new Date("2026-11-06T23:59:59.999+03:00") } });
    await db.saleItem.updateMany({ where: { saleId: sale.id }, data: { costAtSale: 70 } });
    const closed = await syncCostOfSalesBooks(b.orgId, now);
    expect(closed.posted).toBe(0);
    expect(closed.skippedClosed).toBe(1);

    // A bill dated in closed books is booked on the first open day.
    const late = await bill(b, { subtotal: 80, issuedAt: new Date("2026-11-03T09:00:00Z") });
    await bookSupplierBill(db, { orgId: b.orgId, userId: b.userId, billId: late.id });
    const entry = await db.journalEntry.findFirstOrThrow({ where: { orgId: b.orgId, reference: `supplier-bill:${late.id}` } });
    expect(entry.date.getTime()).toBe(new Date("2026-11-07T00:00:00+03:00").getTime());
  });
});

test("the start is the first of one of the next three months, in the business's calendar", () => {
  const choices = stockBooksStartChoices(new Date("2026-12-23T10:00:00Z"), "Africa/Kampala");
  expect(choices.map((c) => c.key)).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
  expect(choices[0].at.toISOString()).toBe("2026-12-31T21:00:00.000Z");
});
