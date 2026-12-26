/**
 * A client with several unpaid invoices gets one statement a month. The row of
 * a statement sent as a PDF did not say whose it was or for which month, so
 * the daily run found none and sent another every morning.
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";

import * as realStatement from "@/lib/pdf/generate-statement";
import { setMessageProvidersForTests } from "@/lib/notifications/providers";

const sent: Array<{ to: string; template: string | undefined }> = [];
let accepts = true;
const restore = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({ businessNumber: "+256700000000", provider: "meta", accessToken: "test-token-value", phoneNumberId: "123456789" }),
  sendWhatsAppPdf: async (to, _file, _caption, _cfg, template) => {
    sent.push({ to, template: template?.name });
    return accepts ? { success: true, messageId: "wamid.s" } : { success: false, error: "(#131042)" };
  },
});
mock.module("@/lib/pdf/generate-statement", () => ({ ...realStatement, generateStatementBuffer: async () => ({ ok: true, buffer: Buffer.from("%PDF"), filename: "statement.pdf" }) }));

const { runPaymentReminders } = await import("@/lib/notifications/payment-reminders");
const { stopWhatsApp } = await import("@/lib/notifications/whatsapp-opt-out");
const { setupTestDb, teardownTestDb, createOrg, mainBranch } = await import("./helpers");

let db: Awaited<ReturnType<typeof setupTestDb>>;
let orgId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "statement-monthly")).id;
  await db.paymentReminderSettings.create({ data: { orgId, enabled: true, dryRun: false, quietHourStart: 0, quietHourEnd: 0 } });
});
afterAll(async () => {
  restore();
  await teardownTestDb();
});

async function owing(phone: string) {
  const client = await db.client.create({ data: { orgId, fullName: "Two Invoices", phone } });
  const branchId = await mainBranch(db, orgId);
  for (const n of [1, 2]) {
    await db.invoice.create({
      data: {
        orgId, branchId, clientId: client.id, invoiceNumber: `INV-${client.id}-${n}`, status: "ISSUED", currency: "UGX",
        totalAmount: 50_000, paidAmount: 0, issuedAt: new Date("2026-10-01"), dueDate: new Date("2026-11-01"),
      },
    });
  }
}
const run = (day: number) => runPaymentReminders({ orgId, now: new Date(Date.UTC(2026, 11, day, 8)) });

test("the statement goes once in the month, and again the next day only when it could not go", async () => {
  await owing("0772000501");
  accepts = false;
  await run(26);
  expect(sent).toHaveLength(1);
  accepts = true;
  await run(27);
  expect(sent).toHaveLength(2);
  await run(28);
  await run(29);
  expect(sent).toHaveLength(2);
});

test("someone who replied STOP gets no statement on WhatsApp", async () => {
  await owing("0772000502");
  await stopWhatsApp(orgId, "0772000502", "Replied STOP");
  sent.length = 0;
  const results = await run(30);
  expect(sent).toEqual([]);
  expect(results.some((r) => r.reason?.includes("replied STOP"))).toBe(true);
});
