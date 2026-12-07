/**
 * Issue #20: one function records a payment on a supplier bill, so the bill
 * page, the payables page and the bulk action all get the same balance check,
 * duplicate check, status and base-currency ledger entry.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";

import { deleteSupplierPayment, recordSupplierPayment } from "@/lib/commercial/supplier-payments";
import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let supplierId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "supplier-pay")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  supplierId = (await db.supplier.create({ data: { orgId, name: "Test Supplier" } })).id;
});
afterAll(teardownTestDb);

async function bill(total: number, currency = "UGX", rate: number | null = null) {
  const row = await db.supplierBill.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), supplierId, createdById: userId,
      billNumber: `BILL-T-${Date.now()}-${n++}`,
      currency, exchangeRateToBase: rate, subtotal: total, totalAmount: total,
    },
    select: { id: true },
  });
  return row.id;
}
const pay = (billId: string, amount: number, extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => recordSupplierPayment(tx, { orgId, userId, billId, amount, baseCurrency: "UGX", ...extra }));
const state = async (billId: string) => {
  const b = await db.supplierBill.findUniqueOrThrow({ where: { id: billId }, select: { paidAmount: true, status: true } });
  return { paid: b.paidAmount, status: b.status };
};
const ledgerTotal = async (paymentId: string) =>
  (await db.journalEntry.findFirst({ where: { orgId, reference: `supplier-pay:${paymentId}` }, select: { totalAmount: true } }))?.totalAmount ?? null;

test("a part payment then the rest moves the bill to PART_PAID then PAID", async () => {
  const id = await bill(100_000);
  expect((await pay(id, 40_000)).status).toBe("RECORDED");
  expect(await state(id)).toEqual({ paid: 40_000, status: "PART_PAID" });
  expect((await pay(id, 60_000)).status).toBe("RECORDED");
  expect(await state(id)).toEqual({ paid: 100_000, status: "PAID" });
});

test("a foreign-currency bill is posted to the ledger in base currency at the bill's rate", async () => {
  const id = await bill(1_000, "AED", 1_000);
  const result = await pay(id, 400, { source: "bulk" });
  if (result.status !== "RECORDED") throw new Error(result.status);
  expect(result.currency).toBe("AED");
  expect(await ledgerTotal(result.paymentId)).toBe(400_000);
  expect(await state(id)).toEqual({ paid: 400, status: "PART_PAID" });
});

test("what left the bank sets the rate when the caller knows it", async () => {
  const id = await bill(1_000, "AED", 1_000);
  const result = await pay(id, 1_000, { baseAmountSent: 1_060_000, feeAmount: 10_000 });
  if (result.status !== "RECORDED") throw new Error(result.status);
  expect(await ledgerTotal(result.paymentId)).toBe(1_050_000);
});

test("more than is owed is refused and records nothing", async () => {
  const id = await bill(50_000);
  expect(await pay(id, 60_000)).toEqual({ status: "OVER_BALANCE", balance: 50_000, currency: "UGX" });
  expect(await db.supplierPayment.count({ where: { billId: id } })).toBe(0);
});

test("the same amount twice in a moment is one payment", async () => {
  const id = await bill(90_000);
  expect((await pay(id, 30_000)).status).toBe("RECORDED");
  expect((await pay(id, 30_000)).status).toBe("DUPLICATE");
  expect(await state(id)).toEqual({ paid: 30_000, status: "PART_PAID" });
});

test("a bill in another organisation is not found", async () => {
  const id = await bill(10_000);
  const other = (await createOrg(db, "supplier-pay-other")).id;
  const result = await db.$transaction((tx) => recordSupplierPayment(tx, { orgId: other, userId, billId: id, amount: 1_000, baseCurrency: "UGX" }));
  expect(result).toEqual({ status: "NOT_FOUND" });
});

test("deleting a payment puts the bill back", async () => {
  const id = await bill(20_000);
  const result = await pay(id, 20_000);
  if (result.status !== "RECORDED") throw new Error(result.status);
  expect(await db.$transaction((tx) => deleteSupplierPayment(tx, { orgId, userId, billId: id, paymentId: result.paymentId }))).toBe(true);
  expect(await state(id)).toEqual({ paid: 0, status: "POSTED" });
});

test("deleting one of two payments leaves the other counted, and a second delete does nothing", async () => {
  const id = await bill(30_000);
  const first = await pay(id, 10_000);
  if (first.status !== "RECORDED") throw new Error(first.status);
  const remove = () => db.$transaction((tx) => deleteSupplierPayment(tx, { orgId, userId, billId: id, paymentId: first.paymentId }));
  // A second payment lands between reading the bill and deleting the first.
  await db.supplierPayment.create({ data: { orgId, branchId: await mainBranch(db, orgId), billId: id, amount: 5_000, currency: "UGX", method: "CASH", createdById: userId } as never });
  await db.supplierBill.update({ where: { id }, data: { paidAmount: { increment: 5_000 } } });

  expect(await remove()).toBe(true);
  expect(await state(id)).toEqual({ paid: 5_000, status: "PART_PAID" });
  expect(await remove()).toBe(false);
  expect(await state(id)).toEqual({ paid: 5_000, status: "PART_PAID" });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("only the supplier payments module writes payments and a bill's paid amount", () => {
  const offenders = [...files("app"), ...files("lib")]
    .filter((file) => file !== "lib/commercial/supplier-payments.ts")
    .filter((file) => {
      const src = readFileSync(file, "utf8");
      return /supplierPayment\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/.test(src)
        || /supplierBill\.(update|updateMany)\([\s\S]{0,300}?data:\s*\{[^}]*paidAmount\s*:/.test(src);
    });
  expect(offenders).toEqual([]);
});
