/**
 * Second review, batch 11 (2026-12-08): sending hours and merged status
 * messages (73), intake replies through the outbox (77), and VAT kept out of
 * revenue and posted to VAT owed (99).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { nextInWindow, statusMessageSendAt } from "@/lib/notifications/client-send-window";
import { vatFraction } from "@/lib/finance/vat-share";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
const src = (f: string) => readFileSync(f, "utf8");
const KLA = "Africa/Kampala"; // UTC+3

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `b11-${Date.now().toString(36)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

test("finding 73: messages wait for 8am to 8pm in the business's zone", () => {
  // 00:05 Kampala -> 08:00 the same day.
  expect(nextInWindow(new Date("2026-12-09T21:05:00Z"), KLA).toISOString()).toBe("2026-12-10T05:00:00.000Z");
  // 14:00 Kampala goes now.
  const noon = new Date("2026-12-09T11:00:00Z");
  expect(nextInWindow(noon, KLA)).toBe(noon);
  // 20:30 Kampala -> 08:00 next day.
  expect(nextInWindow(new Date("2026-12-09T17:30:00Z"), KLA).toISOString()).toBe("2026-12-10T05:00:00.000Z");
});

test("finding 73: a status change replaces the status message still waiting", async () => {
  const job = (await createTestJob(db as never, orgId, userId))!;
  const now = new Date("2026-12-09T08:00:00Z"); // 11:00 Kampala
  const waitingUntil = new Date(now.getTime() + 6 * 60_000);
  const waiting = await db.outboundMessage.create({
    data: {
      orgId, jobId: job.id, channel: "WHATSAPP", status: "PENDING", type: "JOB_STATUS_UPDATE", to: "+256700000000",
      body: "status is now DIAGNOSING", templateVars: JSON.stringify({ newStatus: "DIAGNOSING" }), nextAttemptAt: waitingUntil,
    } as never,
  });
  const sendAt = await statusMessageSendAt({ orgId, jobId: job.id, channel: "WHATSAPP" }, now);
  expect(sendAt?.toISOString()).toBe(waitingUntil.toISOString());
  expect((await db.outboundMessage.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe("DEAD");
});

test("finding 73: a status change soon after one sent waits out the 10 minutes", async () => {
  const job = (await createTestJob(db as never, orgId, userId))!;
  const sentAt = new Date(Date.now() - 3 * 60_000);
  await db.outboundMessage.create({
    data: {
      orgId, jobId: job.id, channel: "WHATSAPP", status: "SENT", type: "JOB_STATUS_UPDATE", to: "+256700000000",
      body: "x", templateVars: JSON.stringify({ newStatus: "IN_REPAIR" }), nextAttemptAt: sentAt, createdAt: sentAt,
    } as never,
  });
  const sendAt = await statusMessageSendAt({ orgId, jobId: job.id, channel: "WHATSAPP" });
  // Ten minutes after the first, or later if that falls outside sending hours.
  expect(sendAt!.getTime()).toBeGreaterThanOrEqual(sentAt.getTime() + 10 * 60_000 - 1000);
});

test("finding 73: automatic client senders use the window; staff replies do not", () => {
  const s = src("lib/notifications/client-messages.ts");
  expect(s.match(/statusMessageSendAt\(/g)?.length).toBe(2);
  expect(s.match(/automaticSendAt\(/g)?.length).toBeGreaterThanOrEqual(5);
  expect(src("lib/complaint-loop.ts")).toContain("sendAt: await automaticSendAt(orgId)");
  expect(src("lib/notifications/portal-reply.ts")).not.toContain("automaticSendAt");
});

test("finding 77: intake approve and reject go through the outbox, linked to the request", () => {
  const s = src("app/(app)/intake/actions.ts");
  expect(s).toContain("sendIntakeDecision(");
  expect(s).not.toContain("sendIntakeApprovalNotification");
  expect(src("lib/notifications/client-messages.ts")).toContain("repairRequestId: input.repairRequestId,");
});

test("finding 99: a payment's VAT is its document's share", () => {
  expect(vatFraction({ sale: { totalAmount: 118_000, vatAmount: 18_000 } })).toBeCloseTo(18 / 118, 6);
  expect(vatFraction({ invoice: { totalAmount: 236, lines: [{ taxAmount: 18 }, { taxAmount: 18 }] } })).toBeCloseTo(36 / 236, 6);
  expect(vatFraction({})).toBe(0);
});

test("finding 99: payments post VAT to 2100, and a void's VAT comes off when voided", () => {
  const post = src("lib/accounting/post.ts");
  expect(post).toContain('{ code: "2100", credit: vat, memo: "VAT collected" }');
  expect(post).toContain('{ code: "2100", debit: vat, memo: "VAT given back" }');
  const vat = src("lib/finance/vat.ts");
  expect(vat).toContain('"VOID"] as const');
  expect(vat).toContain("costOfGoodsAt: window");
});

test("finding 99: profit leaves out the VAT in money received", async () => {
  const { profitFigures } = await import("@/lib/finance/period-figures");
  const base = { moneyIn: 118_000, refunds: 0, technicianCost: 0, costOfGoods: 50_000, expenses: 10_000, bankCharges: 0 };
  expect(profitFigures({ ...base, vatCollected: 18_000 }).netProfit).toBe(40_000);
  expect(profitFigures(base).netProfit).toBe(58_000);
  expect(src("lib/finance/period-figures.ts")).toContain("loadVatInMoneyReceived(orgId, baseCurrency, range, branchId)");
});

test("finding 99: the period's VAT is the VAT share of each payment, less refunds", async () => {
  const { loadVatInMoneyReceived } = await import("@/lib/finance/vat-share");
  const { mainBranch } = await import("./helpers");
  const branchId = await mainBranch(db, orgId);
  const inv = await db.invoice.create({
    data: {
      orgId, branchId, invoiceNumber: `VAT-${Date.now()}`, totalAmount: 118_000, createdById: userId, invoiceType: "SERVICE",
      lines: { create: [{ orgId, description: "Service", quantity: 1, unitPrice: 100_000, lineTotal: 100_000, taxAmount: 18_000 }] },
    } as never,
  });
  const when = new Date("2026-03-15T09:00:00Z");
  await db.payment.create({ data: { orgId, branchId, invoiceId: inv.id, amount: 59_000, receivedAt: when } as never });
  const range = { start: new Date("2026-03-01T00:00:00Z"), end: new Date("2026-03-31T23:59:59Z") };
  expect(await loadVatInMoneyReceived(orgId, "UGX", range)).toBeCloseTo(9_000, 2);
});
