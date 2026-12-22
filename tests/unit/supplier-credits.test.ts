/**
 * Supplier credit notes (owner, 2026-12-23): a credit reduces what is owed,
 * takes returned goods out of stock, and what is not used stays with the
 * supplier for a later bill or comes back as a refund.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
  creditLeft, issueSupplierCredit, recordSupplierRefund, SupplierCreditRefused, applySupplierCredit,
} from "@/lib/procurement/supplier-credits";
import { loadVatFigures } from "@/lib/finance/vat";
import { isSystemEntryReference } from "@/lib/accounting/post";
import { resolveEntrySource } from "@/lib/accounting/journal-entry";
import { createLocation, createOrg, createPart, createUser, mainBranch, seedLocationStock, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let branchId: string;
let supplierId: string;
let otherSupplierId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "supplier-credits")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
  supplierId = (await db.supplier.create({ data: { orgId, name: "Credit Supplier" } })).id;
  otherSupplierId = (await db.supplier.create({ data: { orgId, name: "Another Supplier" } })).id;
});
afterAll(teardownTestDb);

const ISSUED = new Date("2026-10-10T12:00:00Z");
const num = () => `SCN-T-${Date.now()}-${n++}`;

async function bill(opts: { total: number; paid?: number; supplier?: string; currency?: string; grnId?: string } ) {
  const paid = opts.paid ?? 0;
  return db.supplierBill.create({
    data: {
      orgId, branchId, supplierId: opts.supplier ?? supplierId, createdById: userId, currency: opts.currency ?? "UGX",
      billNumber: `BILL-CR-${Date.now()}-${n++}`, status: paid >= opts.total ? "PAID" : paid > 0 ? "PART_PAID" : "POSTED",
      subtotal: opts.total, totalAmount: opts.total, paidAmount: paid, grnId: opts.grnId ?? null,
    },
    select: { id: true },
  });
}

function issue(billId: string | null, lines: Array<{ description: string; quantity: number; unitCost: number; grnItemId?: string }>, extra: { taxAmount?: number; currency?: string; issuedAt?: Date } = {}) {
  return db.$transaction((tx) => issueSupplierCredit(tx, {
    orgId, userId, branchId, creditNumber: num(), supplierId, billId, supplierRef: null,
    currency: extra.currency ?? "UGX", exchangeRateToBase: null, taxAmount: extra.taxAmount ?? 0, reason: "test",
    issuedAt: extra.issuedAt ?? new Date(), lines,
  }));
}

describe("a credit note on a bill", () => {
  test("settles what is owed on it, as credit, not cash", async () => {
    const b = await bill({ total: 1000 });
    const credit = await issue(b.id, [{ description: "Price corrected", quantity: 1, unitCost: 300 }]);
    expect(credit.usedOnBill).toBe(300);
    const after = await db.supplierBill.findUniqueOrThrow({ where: { id: b.id } });
    expect(after.paidAmount).toBe(300);
    expect(after.creditedAmount).toBe(300);
    expect(after.status).toBe("PART_PAID");
    expect(await db.supplierPayment.count({ where: { billId: b.id } })).toBe(0);
    expect(await db.journalEntry.count({ where: { orgId, reference: { contains: credit.id } } })).toBe(0);
  });

  test("larger than what is owed leaves the rest with the supplier", async () => {
    const b = await bill({ total: 1000, paid: 800 });
    const credit = await issue(b.id, [{ description: "Two returned", quantity: 2, unitCost: 250 }]);
    expect(credit.usedOnBill).toBe(200);
    expect((await db.supplierBill.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("PAID");
    expect(creditLeft(await db.supplierCredit.findUniqueOrThrow({ where: { id: credit.id } }))).toBe(300);
  });
});

describe("spare credit", () => {
  test("is used on a later bill from the same supplier, in the same currency", async () => {
    const spare = await issue(null, [{ description: "Goodwill", quantity: 1, unitCost: 500 }]);
    const later = await bill({ total: 400 });
    await db.$transaction((tx) => applySupplierCredit(tx, { orgId, userId, creditId: spare.id, billId: later.id, amount: 400 }));
    expect((await db.supplierBill.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("PAID");
    expect(creditLeft(await db.supplierCredit.findUniqueOrThrow({ where: { id: spare.id } }))).toBe(100);
  });

  test("is refused on another supplier's bill, another currency, or past what is left", async () => {
    const spare = await issue(null, [{ description: "Goodwill", quantity: 1, unitCost: 100 }]);
    const theirs = await bill({ total: 400, supplier: otherSupplierId });
    const dollars = await bill({ total: 400, currency: "USD" });
    const ours = await bill({ total: 400 });
    const use = (billId: string, amount: number) => db.$transaction((tx) => applySupplierCredit(tx, { orgId, userId, creditId: spare.id, billId, amount }));
    await expect(use(theirs.id, 50)).rejects.toBeInstanceOf(SupplierCreditRefused);
    await expect(use(dollars.id, 50)).rejects.toBeInstanceOf(SupplierCreditRefused);
    await expect(use(ours.id, 150)).rejects.toBeInstanceOf(SupplierCreditRefused);
  });

  test("paid back by the supplier is cash in: Dr cash, Cr cost of sales", async () => {
    const spare = await issue(null, [{ description: "Refund due", quantity: 1, unitCost: 700 }]);
    const refund = await db.$transaction((tx) => recordSupplierRefund(tx, {
      orgId, userId, creditId: spare.id, amount: 700, baseCurrency: "UGX", method: "MOBILE_MONEY", reference: "MM-1",
    }));
    const entry = await db.journalEntry.findFirstOrThrow({ where: { orgId, reference: `supplier-refund:${refund.id}` }, include: { lines: { include: { account: true } } } });
    const line = (code: string) => entry.lines.find((l) => l.account.code === code);
    expect(line("1020")?.debit).toBe(700);
    expect(line("5000")?.credit).toBe(700);
    // The system's own entry: not voided by hand, and it opens its credit note.
    expect(isSystemEntryReference(entry.reference)).toBe(true);
    const source = await resolveEntrySource(orgId, entry.reference!, { id: userId, role: "ADMIN" as const, branchId: null });
    expect(source?.href).toBe(`/inventory/supplier-credits/${spare.id}`);
    await expect(db.$transaction((tx) => recordSupplierRefund(tx, {
      orgId, userId, creditId: spare.id, amount: 1, baseCurrency: "UGX", method: "CASH", reference: null,
    }))).rejects.toBeInstanceOf(SupplierCreditRefused);
  });
});

describe("goods sent back", () => {
  test("leave stock where they arrived, and no more than came in", async () => {
    const location = await createLocation(db, orgId, "Returns Store");
    const part = await createPart(db, orgId, { qty: 10 });
    await seedLocationStock(db, orgId, part.id, location.id, 10);
    const grn = await db.goodsReceived.create({
      data: {
        orgId, branchId, grnNumber: `GRN-CR-${Date.now()}-${n++}`, supplierId, locationId: location.id, createdById: userId,
        items: { create: [{ partId: part.id, description: "Screen", quantity: 5, unitCost: 100 }] },
      },
      include: { items: true },
    });
    const b = await bill({ total: 500, grnId: grn.id });
    const grnItemId = grn.items[0].id;

    await issue(b.id, [{ description: "Screen", quantity: 2, unitCost: 100, grnItemId }]);
    expect((await db.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand).toBe(8);
    const move = await db.partStockTransaction.findFirstOrThrow({ where: { orgId, partId: part.id, sourceType: "SUPPLIER_RETURN" } });
    expect(move.type).toBe("OUT");
    expect(move.quantity).toBe(2);
    expect(move.locationId).toBe(location.id);

    await expect(issue(b.id, [{ description: "Screen", quantity: 4, unitCost: 100, grnItemId }])).rejects.toBeInstanceOf(SupplierCreditRefused);
    expect((await db.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand).toBe(8);
  });
});

describe("VAT", () => {
  test("a credit note takes back purchase VAT in the month it is dated", async () => {
    const window = { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-10-31T23:59:59Z") };
    const before = await loadVatFigures({ orgId, baseCurrency: "UGX", ...window });
    await issue(null, [{ description: "Returned", quantity: 1, unitCost: 1000 }], { taxAmount: 180, issuedAt: ISSUED });
    const after = await loadVatFigures({ orgId, baseCurrency: "UGX", ...window });
    expect(after.purchases.vat).toBe(before.purchases.vat - 180);
    expect(after.purchases.net).toBe(before.purchases.net - 1000);
  });
});
