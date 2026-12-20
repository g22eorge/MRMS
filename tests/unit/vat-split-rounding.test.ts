/**
 * A part payment whose VAT share lands on exactly half a shilling still posts
 * (owner, 2026-12-20). The VAT used to be rounded to the cent and then every
 * ledger line rounded to whole shillings, so both the VAT and the revenue line
 * rounded up, the entry came out one shilling over, and the payment was
 * refused: 25,000 on a 50,000 sale carrying 7,627 VAT could never be taken.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { postRefund, postSalePayment } from "@/lib/accounting/post";

import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let saleId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `vat-split-${Math.random().toString(36).slice(2, 8)}`)).id;
  await db.organization.update({ where: { id: orgId }, data: { baseCurrency: "UGX" } });
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
  const sale = await db.sale.create({
    data: { orgId, branchId, saleNumber: `S-${orgId}`, status: "OPEN", totalAmount: 50_000, vatAmount: 7_627, createdById: userId } as never,
  });
  saleId = sale.id;
});
afterAll(teardownTestDb);

async function lines(reference: string) {
  const entry = await db.journalEntry.findFirst({
    where: { orgId, reference },
    select: { lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
  });
  return entry?.lines ?? [];
}

test("a part payment with a half-shilling VAT share posts and balances", async () => {
  for (const amount of [25_000, 12_400, 18_700, 31_300, 37_600]) {
    const payment = await db.payment.create({ data: { orgId, branchId, saleId, amount, method: "CASH" } as never });
    const reference = `pay:${payment.id}`;
    await db.$transaction((tx) => postSalePayment(tx, { orgId, userId, amount, method: "CASH", reference, description: "Part payment" }));

    const posted = await lines(reference);
    const debit = posted.reduce((s, l) => s + l.debit, 0);
    const credit = posted.reduce((s, l) => s + l.credit, 0);
    expect(debit).toBe(amount);
    expect(credit).toBe(amount);
    // Whole shillings on every line.
    for (const l of posted) {
      expect(Number.isInteger(l.debit)).toBe(true);
      expect(Number.isInteger(l.credit)).toBe(true);
    }
  }
});

test("a refund with a half-shilling VAT share posts and balances", async () => {
  const refund = await db.refund.create({ data: { orgId, branchId, saleId, amount: 25_000, createdById: userId } as never });
  const reference = `refund:${refund.id}`;
  await db.$transaction((tx) => postRefund(tx, { orgId, userId, amount: 25_000, method: "CASH", reference, description: "Refund" }));

  const posted = await lines(reference);
  expect(posted.reduce((s, l) => s + l.debit, 0)).toBe(25_000);
  expect(posted.reduce((s, l) => s + l.credit, 0)).toBe(25_000);
});
