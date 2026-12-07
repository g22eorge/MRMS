/**
 * A document's "paid on" date is when the money came in, not when someone
 * last looked at it (issue #23).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let cashier = "";
let later = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "paid-on")).id;
  cashier = (await createUser(db, orgId, { role: "ADMIN" })).id;
  later = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const sync = (invoiceId: string, actorUserId: string) =>
  db.$transaction((tx) => syncInvoicePaymentState(tx, { orgId, invoiceId, baseCurrency: "UGX", actorUserId }));

test("the paid date is the last payment's date and survives later syncs", async () => {
  const job = (await createTestJob(db, orgId, cashier))!;
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), jobId: job.id, invoiceNumber: `PO-${Date.now()}`, totalAmount: 100, invoiceType: "SERVICE" } as never });
  const first = new Date("2026-03-10T09:00:00Z");
  const second = new Date("2026-03-14T15:30:00Z");
  await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceId: invoice.id, amount: 40, currency: "UGX", method: "CASH", receivedAt: first } as never });
  await sync(invoice.id, cashier);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt).toBeNull();

  await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceId: invoice.id, amount: 60, currency: "UGX", method: "CASH", receivedAt: second } as never });
  await sync(invoice.id, cashier);
  const paid = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  expect(paid.status).toBe("PAID");
  expect(paid.paidAt?.toISOString()).toBe(second.toISOString());

  // Someone else downloads the invoice months later: the sync runs again.
  await sync(invoice.id, later);
  const again = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  expect(again.paidAt?.toISOString()).toBe(second.toISOString());
  const jobRow = await db.job.findUniqueOrThrow({ where: { id: job.id }, select: { clientPaid: true, clientPaidAt: true, clientPaidById: true } });
  expect(jobRow.clientPaid).toBe(true);
  expect(jobRow.clientPaidAt?.toISOString()).toBe(second.toISOString());
  expect(jobRow.clientPaidById).toBe(cashier);
});

test("an invoice with nothing to pay keeps the date it was first settled", async () => {
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `PO0-${Date.now()}`, totalAmount: 0, invoiceType: "SERVICE" } as never });
  await sync(invoice.id, cashier);
  const first = (await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt;
  expect(first).not.toBeNull();
  await new Promise((r) => setTimeout(r, 15));
  await sync(invoice.id, later);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt?.toISOString()).toBe(first?.toISOString());
});

test("a refunded invoice is unpaid again, and paying it back dates it by the new payment", async () => {
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `PO2-${Date.now()}`, totalAmount: 50, invoiceType: "SERVICE" } as never });
  const payment = await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceId: invoice.id, amount: 50, currency: "UGX", method: "CASH", receivedAt: new Date("2026-04-01T08:00:00Z") } as never });
  await sync(invoice.id, cashier);
  await db.payment.delete({ where: { id: payment.id } });
  await sync(invoice.id, cashier);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt).toBeNull();
  const repaid = new Date("2026-04-09T10:00:00Z");
  await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceId: invoice.id, amount: 50, currency: "UGX", method: "CASH", receivedAt: repaid } as never });
  await sync(invoice.id, cashier);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt?.toISOString()).toBe(repaid.toISOString());
});

test("a sale's paid date is its last payment's date", async () => {
  const sale = await db.sale.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleNumber: `PO-S-${Date.now()}`, totalAmount: 80, subtotal: 80, currency: "UGX", createdById: cashier } as never });
  const at = new Date("2026-05-02T11:00:00Z");
  await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleId: sale.id, amount: 80, currency: "UGX", method: "CASH", receivedAt: at } as never });
  await db.$transaction((tx) => syncSalePaymentState(tx, { orgId, saleId: sale.id }));
  await db.$transaction((tx) => syncSalePaymentState(tx, { orgId, saleId: sale.id }));
  expect((await db.sale.findUniqueOrThrow({ where: { id: sale.id } })).paidAt?.toISOString()).toBe(at.toISOString());
});
