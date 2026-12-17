/**
 * Issue #11, slice 4: bringing old job billing records in line with ADR-006,
 * as the owner decided.
 *
 * - A finished job with nothing to charge and no invoice gets a PAID zero
 *   invoice, as new no-charge jobs now do.
 * - A job marked client-paid by hand, with a bill and no invoice, gets its
 *   invoice issued and the payment recorded on the date it was marked paid,
 *   with its receipt and ledger posting on that date.
 *
 * Both are idempotent: a second run changes nothing. Data-heal runs them.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { invoiceNoChargeJob, recordLegacyClientPayment } from "@/lib/commercial/job-invoice";
import { runDataHeal } from "@/lib/data-heal";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `legacy-billing-${Math.random().toString(36).slice(2, 8)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function finishedJob(data: Record<string, unknown>) {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  await db.job.update({ where: { id: job.id }, data: { status: "COMPLETED", completedAt: new Date("2026-05-20T10:00:00Z"), ...data } });
  return job.id;
}

test("a no-charge finished job gets a PAID zero invoice and reads paid", async () => {
  const jobId = await finishedJob({ clientBill: null, clientPaid: false });
  const result = await db.$transaction((tx) => invoiceNoChargeJob(tx, { orgId, jobId, actorUserId: userId }));
  expect(result.ok).toBe(true);

  const job = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientBill: true, clientPaid: true } });
  const invoice = await db.invoice.findFirstOrThrow({ where: { jobId }, select: { status: true, totalAmount: true } });
  expect({ bill: job.clientBill, paid: job.clientPaid, status: invoice.status, total: Number(invoice.totalAmount) })
    .toEqual({ bill: 0, paid: true, status: "PAID", total: 0 });
});

test("a job marked paid by hand gets its invoice and a payment on the paid date", async () => {
  const paidAt = new Date("2026-05-24T09:30:00Z");
  const stamped = `TEST/INV/${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
  const jobId = await finishedJob({ clientBill: 300_000, clientPaid: true, clientPaidAt: paidAt, clientPaidById: userId, invoiceNumber: stamped });

  const result = await db.$transaction((tx) => recordLegacyClientPayment(tx, { orgId, jobId }));
  expect(result.ok).toBe(true);

  const invoice = await db.invoice.findFirstOrThrow({
    where: { jobId },
    select: { id: true, invoiceNumber: true, status: true, payments: { select: { id: true, amount: true, receivedAt: true, method: true } } },
  });
  expect(invoice.invoiceNumber).toBe(stamped);
  expect(invoice.status).toBe("PAID");
  expect(invoice.payments).toHaveLength(1);
  expect(Number(invoice.payments[0]!.amount)).toBe(300_000);
  expect(invoice.payments[0]!.receivedAt.getTime()).toBe(paidAt.getTime());

  const receipt = await db.receipt.findFirstOrThrow({ where: { paymentId: invoice.payments[0]!.id }, select: { issuedAt: true } });
  expect(receipt.issuedAt.getTime()).toBe(paidAt.getTime());
  const entry = await db.journalEntry.findFirstOrThrow({ where: { orgId, reference: `pay:${invoice.payments[0]!.id}` }, select: { date: true } });
  expect(entry.date.getTime()).toBe(paidAt.getTime());
  expect((await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientPaid: true } })).clientPaid).toBe(true);
});

test("running either again changes nothing", async () => {
  const noCharge = await finishedJob({ clientBill: 0, clientPaid: false });
  const paid = await finishedJob({ clientBill: 80_000, clientPaid: true, clientPaidAt: new Date("2026-06-01T08:00:00Z"), clientPaidById: userId });
  for (let i = 0; i < 2; i += 1) {
    await db.$transaction((tx) => invoiceNoChargeJob(tx, { orgId, jobId: noCharge, actorUserId: userId }));
    await db.$transaction((tx) => recordLegacyClientPayment(tx, { orgId, jobId: paid }));
  }
  expect(await db.invoice.count({ where: { jobId: { in: [noCharge, paid] } } })).toBe(2);
  expect(await db.payment.count({ where: { invoice: { jobId: paid } } })).toBe(1);
});

test("data-heal's dry run lists such jobs without changing them", async () => {
  // The dry run lists the 50 earliest-finished jobs across the database, and
  // a dry run leaves its jobs behind, so each run's jobs finish before every
  // earlier run's: a second earlier for each second later. Sharing one date,
  // they fell off the list once enough runs had piled up (1 run in 4).
  const completedAt = new Date(Date.UTC(2000, 0, 1) - Math.floor(Date.now() / 1000) * 1000);
  const noCharge = await finishedJob({ clientBill: null, clientPaid: false, completedAt });
  const paid = await finishedJob({ clientBill: 50_000, clientPaid: true, clientPaidAt: new Date("2026-06-02T08:00:00Z"), clientPaidById: userId, completedAt });
  const numbers = await db.job.findMany({ where: { id: { in: [noCharge, paid] } }, select: { id: true, jobNumber: true } });
  const byId = new Map(numbers.map((n) => [n.id, n.jobNumber]));

  const preview = await runDataHeal(db, { dryRun: true });
  expect(preview.noChargeJobsInvoiced).toContain(byId.get(noCharge));
  expect(preview.paidJobsRecorded).toContain(byId.get(paid));
  expect(await db.invoice.count({ where: { jobId: { in: [noCharge, paid] } } })).toBe(0);
  // It reads every business in the scratch database, which keeps growing.
}, 30_000);
