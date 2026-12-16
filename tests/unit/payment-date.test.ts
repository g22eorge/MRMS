/**
 * A payment can be dated the day it was taken, and moving it moves its
 * receipt, its book entry and the month its invoice counts in
 * (design review Z1b, owner 2026-12-16).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { paidOnFromInput, redatePayment } from "@/lib/commercial/payment-date";
import { eatDateKey } from "@/lib/date-eat";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "pay-date")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function paidInvoice(total: number) {
  const row = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `PD-${Date.now()}-${n++}`, totalAmount: total, invoiceType: "SERVICE" } as never });
  const paid = await db.$transaction((tx) => recordInvoicePayment(tx, { orgId, userId, baseCurrency: "UGX", invoiceId: row.id, amount: total, method: "CASH" } as never));
  if (paid.status !== "RECORDED") throw new Error(paid.status);
  return { invoiceId: row.id, paymentId: paid.paymentId };
}

test("a date box reads today as now, an earlier day at midday, and refuses tomorrow", () => {
  const now = new Date("2026-12-16T09:30:00.000+03:00");
  expect(paidOnFromInput("", now)).toEqual({ ok: true, at: now });
  expect(paidOnFromInput("2026-12-16", now)).toEqual({ ok: true, at: now });
  const earlier = paidOnFromInput("2026-08-07", now);
  expect(earlier.ok && eatDateKey(earlier.at)).toBe("2026-08-07");
  expect(paidOnFromInput("2026-12-17", now).ok).toBe(false);
  expect(paidOnFromInput("7/8/2026", now).ok).toBe(false);
});

test("moving a payment moves its receipt, book entry, paid date and cost month", async () => {
  const { invoiceId, paymentId } = await paidInvoice(500);
  const august = new Date("2026-08-07T12:00:00.000+03:00");

  const moved = await db.$transaction((tx) => redatePayment(tx, { orgId, userId, paymentId, receivedAt: august, baseCurrency: "UGX" }));
  expect(moved).toBe(true);

  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  expect(payment.receivedAt.toISOString()).toBe(august.toISOString());
  const receipt = await db.receipt.findFirstOrThrow({ where: { orgId, paymentId } });
  expect(receipt.issuedAt.toISOString()).toBe(august.toISOString());

  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  expect(invoice.paidAt?.toISOString()).toBe(august.toISOString());
  expect(invoice.costOfGoodsAt?.toISOString()).toBe(august.toISOString());

  // The money left the day it was entered and arrived in August: what is
  // still standing (entries less their reversals) is dated August.
  const entries = await db.journalEntry.findMany({
    where: { orgId, OR: [{ reference: `pay:${paymentId}` }, { reference: { startsWith: `pay:${paymentId}:` } }] },
    select: { reference: true, date: true },
  });
  const standing = entries.filter((e) => !e.reference?.endsWith(":reversal") && !entries.some((r) => r.reference === `${e.reference}:reversal`));
  expect(standing.length).toBe(1);
  expect(eatDateKey(standing[0].date)).toBe("2026-08-07");
});

test("the same day again changes nothing, and another business's payment is not found", async () => {
  const { paymentId } = await paidInvoice(80);
  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  expect(await db.$transaction((tx) => redatePayment(tx, { orgId, userId, paymentId, receivedAt: payment.receivedAt, baseCurrency: "UGX" }))).toBe(false);
  const other = (await createOrg(db, "pay-date-other")).id;
  expect(await db.$transaction((tx) => redatePayment(tx, { orgId: other, userId, paymentId, receivedAt: new Date("2026-08-01T12:00:00+03:00"), baseCurrency: "UGX" }))).toBe(false);
});
