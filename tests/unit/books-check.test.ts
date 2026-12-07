/**
 * The books check names what is missing from cash-basis books, which always
 * say "balanced".
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { postSalePayment } from "@/lib/accounting/post";
import { loadBooksCheck } from "@/lib/finance/books-check";
import { saveOpeningBalances } from "@/lib/finance/opening-balances";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
});
beforeEach(async () => {
  orgId = (await createOrg(db, `books-check-${n++}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
});
afterAll(teardownTestDb);

const check = () => loadBooksCheck({ orgId, baseCurrency: "UGX", formatMoney: (a) => `UGX ${a}` });
const ids = async () => (await check()).findings.map((f) => f.id);
const day = 86_400_000;

test("a new business is asked for its starting position", async () => {
  const result = await check();
  expect(result.findings.map((f) => f.id)).toEqual(["no-opening"]);
  expect(result.actionCount).toBe(1);
});

test("the request goes once the starting position is saved", async () => {
  await db.$transaction((tx) =>
    saveOpeningBalances(tx, { orgId, userId, date: new Date(), amounts: { till: 1000, mobile: 0, bank: 0, stock: 0, loan: 0 } }),
  );
  expect(await ids()).not.toContain("no-opening");
});

test("a payment with no books entry is reported until it is posted", async () => {
  const payment = await db.payment.create({ data: { orgId, branchId, amount: 5000, method: "CASH" } });
  expect(await ids()).toContain("outside-books");

  await db.$transaction((tx) =>
    postSalePayment(tx, { orgId, userId, amount: 5000, method: "CASH", reference: `pay:${payment.id}` }),
  );
  expect(await ids()).not.toContain("outside-books");
});

test("an adjustment is books-only and is not reported", async () => {
  await db.payment.create({ data: { orgId, branchId, amount: 100, method: "CASH", kind: "ADJUSTMENT" } });
  expect(await ids()).not.toContain("outside-books");
});

test("an old unticked bank line is reported, and goes once ticked", async () => {
  const account = await db.bankAccount.create({
    data: { orgId, name: "Till", bankName: "Till", currency: "UGX", openingBalance: 0, currentBalance: 0, ledgerCode: "1010" },
  });
  const line = await db.bankTransaction.create({
    data: { orgId, bankAccountId: account.id, date: new Date(Date.now() - 20 * day), description: "Sale", amount: 100, type: "CREDIT" },
  });
  await db.bankTransaction.create({
    data: { orgId, bankAccountId: account.id, date: new Date(Date.now() - 2 * day), description: "Recent", amount: 100, type: "CREDIT" },
  });
  const found = (await check()).findings.find((f) => f.id === "unchecked");
  expect(found?.body).toContain("1 line is");

  await db.bankTransaction.update({ where: { id: line.id }, data: { reconciledAt: new Date() } });
  expect(await ids()).not.toContain("unchecked");
});

test("a bank account added by hand is noted as outside the books", async () => {
  const account = await db.bankAccount.create({
    data: { orgId, name: "Savings", bankName: "Stanbic", currency: "UGX", openingBalance: 0, currentBalance: 0 },
  });
  await db.bankTransaction.create({
    data: { orgId, bankAccountId: account.id, date: new Date(), description: "Deposit", amount: 100, type: "CREDIT", reconciledAt: new Date() },
  });
  const found = (await check()).findings.find((f) => f.id === "manual-accounts");
  expect(found?.tone).toBe("info");
  expect(found?.body).toContain("Savings");
});
