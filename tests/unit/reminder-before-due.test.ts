/**
 * A person can remind a client before an invoice is late, and a WhatsApp
 * message saved in Settings keeps its blanks in the order they stand (Dec 2026).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

type Sent = { channel: string; to: string; body: string; metaTemplateName?: string | null; metaTemplateVars?: string | null; invoiceId?: string };
const sent: Sent[] = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  sendMessage: async (input: Sent) => {
    sent.push(input);
    return { outboxId: "ob_test", status: "SENT" };
  },
}));

const { sendOverdueInvoiceReminder, sendOverdueInvoiceRemindersForBucket } = await import("@/lib/commercial/invoice-reminders");
const { eatDateKey } = await import("@/lib/date-eat");
const { extractTemplateVariables, keepVariableOrder } = await import("@/lib/notifications/templates");
const { MONEY_MESSAGES, moneyMessageBlanks, moneyMessageBody } = await import("@/lib/notifications/money-messages");
const { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let clientId: string;

const DAY = 86_400_000;
const upcoming = MONEY_MESSAGES.find((m) => m.key === "PAYMENT_REMINDER_UPCOMING")!;

async function invoice(number: string, dueDate: Date, data: Record<string, unknown> = {}) {
  return db.invoice.create({
    data: { orgId, branchId: await mainBranch(db, orgId), clientId, invoiceNumber: number, issuedAt: new Date(dueDate.getTime() - 30 * DAY), dueDate, currency: "UGX", totalAmount: 350_000, paidAmount: 0, status: "ISSUED", ...data },
  });
}

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "before-due")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  clientId = (await db.client.create({ data: { orgId, fullName: "Peter", phone: "0701000111", email: null } })).id;
  await db.communicationTemplate.create({
    data: {
      orgId, key: upcoming.key, channel: "WHATSAPP", label: upcoming.label, body: moneyMessageBody(upcoming, "Eagle Info Solutions"),
      variables: JSON.stringify(extractTemplateVariables(moneyMessageBody(upcoming, "Eagle Info Solutions"))),
      metaTemplateName: upcoming.name, metaLanguageCode: "en", isActive: true,
    },
  });
});
afterAll(async () => {
  await db.invoice.deleteMany({ where: { orgId } });
  await teardownTestDb();
});
beforeEach(() => { sent.length = 0; });

describe("a reminder sent by hand", () => {
  test("goes before the due date, in the approved words, with each word in its own blank", async () => {
    const due = new Date("2099-01-20T09:00:00Z");
    const row = await invoice("INV-BD-1", due);
    const result = await sendOverdueInvoiceReminder({ orgId, invoiceId: row.id, actorUserId: userId });
    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.metaTemplateName).toBe("payment_reminder_upcoming_v1");
    expect(JSON.parse(sent[0]!.metaTemplateVars!)).toEqual(["Peter", "INV-BD-1", "UGX 350,000", "20 Jan 2099"]);
    expect(sent[0]!.body).toBe(
      "Hello Peter,\n\nInvoice INV-BD-1 for UGX 350,000 is due on 20 Jan 2099.\n\nIf you have already paid, thank you, and please ignore this message.\n\nEagle Info Solutions",
    );
  });

  test("never for one that is void, paid or a draft", async () => {
    const due = new Date("2099-02-20T09:00:00Z");
    for (const [n, data] of [["V", { status: "VOID" }], ["P", { status: "PAID", paidAmount: 350_000 }], ["D", { status: "DRAFT" }]] as const) {
      const row = await invoice(`INV-BD-${n}`, due, data);
      expect((await sendOverdueInvoiceReminder({ orgId, invoiceId: row.id })).ok).toBe(false);
    }
    expect(sent).toHaveLength(0);
  });

  test("one that is late keeps the late words", async () => {
    const row = await invoice("INV-BD-LATE", new Date(Date.now() - 10 * DAY));
    expect((await sendOverdueInvoiceReminder({ orgId, invoiceId: row.id })).ok).toBe(true);
    expect(sent[0]!.body).toContain("days overdue");
    expect(sent[0]!.metaTemplateName ?? null).toBeNull();
  });
});

test("the day after the due day is late already, whatever the hour", async () => {
  const yesterdayLate = new Date(`${eatDateKey(new Date(Date.now() - DAY))}T20:59:00Z`); // 11:59 PM in Kampala
  const row = await invoice("INV-BD-YESTERDAY", yesterdayLate);
  expect((await sendOverdueInvoiceReminder({ orgId, invoiceId: row.id })).ok).toBe(true);
  expect(sent[0]!.body).toContain("1 day overdue");
});

test("reminding everyone who is late still leaves out those who are not", async () => {
  await db.invoice.deleteMany({ where: { orgId } });
  await invoice("INV-BD-NOTYET", new Date(Date.now() + 20 * DAY));
  const summary = await sendOverdueInvoiceRemindersForBucket({ orgId, bucket: "all" });
  expect(summary.sent).toBe(0);
  expect(sent).toHaveLength(0);
});

describe("the blanks of a message saved in Settings", () => {
  test("stand in the order of the text, for every money message", () => {
    for (const message of MONEY_MESSAGES) {
      expect(extractTemplateVariables(moneyMessageBody(message, "Eagle Info Solutions"))).toEqual(moneyMessageBlanks(message));
    }
    expect(extractTemplateVariables("{b} {a} {b}")).toEqual(["b", "a"]);
  });

  test("keep the stored order on an edit that leaves the same blanks", () => {
    expect(keepVariableOrder('["a","b"]', ["b", "a"])).toEqual(["a", "b"]);
    expect(keepVariableOrder('["a","b"]', ["b", "c"])).toEqual(["b", "c"]);
    expect(keepVariableOrder(null, ["b"])).toEqual(["b"]);
    expect(keepVariableOrder("not json", ["b"])).toEqual(["b"]);
  });
});
