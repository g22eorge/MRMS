import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
  nextScheduledDate,
  raiseDueRecurringInvoices,
  raiseDueRecurringInvoicesForOrg,
  raiseRecurringInvoice,
} from "@/lib/commercial/recurring-invoices";
import { advanceRecurringDate } from "@/lib/commercial/recurring-schedule";
import { prisma } from "@/lib/prisma";
import { ensureMainBranch } from "@/lib/branches/scope";

/**
 * The daily job raises a recurring invoice that is active, ticked to raise by
 * itself, and due; once, however many times it runs.
 */
const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const orgId = `org_ri_${stamp}`;
const otherOrgId = `org_ri_other_${stamp}`;
const orgs = [orgId, otherOrgId];
const now = new Date("2026-06-10T06:15:00.000Z");
const dueDate = new Date("2026-06-10T00:00:00.000Z");
const longAgo = new Date("2026-01-05T00:00:00.000Z");
const later = new Date("2026-06-11T00:00:00.000Z");

const ids: Record<string, string> = {};

async function recurring(
  key: string,
  org: string,
  data: { nextDueAt: Date; autoIssue?: boolean; isActive?: boolean; frequency?: "WEEKLY" | "MONTHLY" },
) {
  const row = await prisma.recurringInvoice.create({
    data: {
      orgId: org,
      branchId: await ensureMainBranch(prisma, org),
      clientId: ids[`client_${org}`],
      createdById: ids[`user_${org}`],
      subject: `Retainer ${key} ${stamp}`,
      frequency: data.frequency ?? "MONTHLY",
      nextDueAt: data.nextDueAt,
      autoIssue: data.autoIssue ?? true,
      isActive: data.isActive ?? true,
      items: {
        create: [
          { description: "Support", quantity: 2, unitPrice: 50_000, discountAmount: 10_000, lineTotal: 90_000 },
          { description: "Hosting", quantity: 1, unitPrice: 30_000, discountAmount: 0, lineTotal: 30_000 },
        ],
      },
    },
  });
  ids[key] = row.id;
  return row;
}

const invoicesFor = (key: string, org = orgId) =>
  prisma.invoice.findMany({ where: { orgId: org, subject: `Retainer ${key} ${stamp}` }, include: { lines: true } });

beforeAll(async () => {
  for (const id of orgs) {
    await prisma.organization.create({ data: { id, name: `Recurring ${id}`, slug: id } });
    const user = await prisma.user.create({
      data: { name: "Finance", email: `fin-${id}@test.local`, orgId: id, role: "ADMIN" } as never,
    });
    const client = await prisma.client.create({
      data: { fullName: `Client ${id}`, phone: `07${Math.floor(Math.random() * 1e8)}`, orgId: id } as never,
    });
    ids[`user_${id}`] = user.id;
    ids[`client_${id}`] = client.id;
  }
  await recurring("due", orgId, { nextDueAt: dueDate });
  await recurring("unticked", orgId, { nextDueAt: dueDate, autoIssue: false });
  await recurring("paused", orgId, { nextDueAt: dueDate, isActive: false });
  await recurring("notyet", orgId, { nextDueAt: later });
  await recurring("theirs", otherOrgId, { nextDueAt: dueDate });
});

afterAll(async () => {
  const invoices = await prisma.invoice.findMany({ where: { orgId: { in: orgs } }, select: { id: true } });
  await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: invoices.map((i) => i.id) } } });
  await prisma.invoice.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.recurringInvoice.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.documentSequence.deleteMany({ where: { orgId: { in: orgs } } }).catch(() => {});
  await prisma.client.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.user.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.branch.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } }).catch(() => {});
  await prisma.$disconnect();
});

describe("the daily recurring-invoice run", () => {
  test("raises a due, ticked, active one once across two runs", async () => {
    const first = await raiseDueRecurringInvoicesForOrg(orgId, now);
    expect(first).toEqual({ due: 1, raised: 1, skipped: 0, failed: 0 });

    const second = await raiseDueRecurringInvoicesForOrg(orgId, now);
    expect(second).toEqual({ due: 0, raised: 0, skipped: 0, failed: 0 });

    const raised = await invoicesFor("due");
    expect(raised).toHaveLength(1);
    const [invoice] = raised;
    expect(invoice.status).toBe("ISSUED");
    expect(invoice.totalAmount).toBe(120_000);
    expect(invoice.lines).toHaveLength(2);
    expect(invoice.clientId).toBe(ids[`client_${orgId}`]);
    expect(invoice.createdById).toBe(ids[`user_${orgId}`]);

    // No signed-in person: the invoice goes on the business's main branch.
    const main = await prisma.branch.findFirstOrThrow({ where: { orgId, isDefault: true } });
    expect(invoice.branchId).toBe(main.id);

    const rec = await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.due } });
    expect(rec.nextDueAt.getTime()).toBe(nextScheduledDate(dueDate, "MONTHLY", now).getTime());
    expect(rec.nextDueAt.getTime()).toBeGreaterThan(now.getTime());
    expect(rec.lastIssuedAt?.getTime()).toBe(now.getTime());

    const audit = await prisma.systemAuditEvent.findFirst({
      where: { orgId, entityType: "Invoice", entityId: invoice.id, action: "RECURRING_INVOICE_ISSUED" },
    });
    expect(audit).not.toBeNull();
    expect(audit?.actorUserId).toBeNull();
  });

  test("leaves an unticked, a paused and a not-yet-due one alone", async () => {
    for (const key of ["unticked", "paused", "notyet"]) {
      expect(await invoicesFor(key)).toHaveLength(0);
    }
    expect((await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.unticked } })).nextDueAt.getTime()).toBe(dueDate.getTime());
    expect((await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.paused } })).nextDueAt.getTime()).toBe(dueDate.getTime());
    expect((await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.notyet } })).nextDueAt.getTime()).toBe(later.getTime());
  });

  test("a run for one business does not touch another's", async () => {
    expect(await invoicesFor("theirs", otherOrgId)).toHaveLength(0);
    expect((await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.theirs } })).nextDueAt.getTime()).toBe(dueDate.getTime());
    // Nor can one business's id be used to raise another's.
    expect(await raiseRecurringInvoice({ orgId, recurringId: ids.theirs, scheduledFor: dueDate, now }))
      .toEqual({ raised: false, reason: "not-found" });
  });

  test("two runs at the same moment raise it once", async () => {
    await recurring("race", orgId, { nextDueAt: dueDate });
    const results = await Promise.all([
      raiseRecurringInvoice({ orgId, recurringId: ids.race, scheduledFor: dueDate, now }),
      raiseRecurringInvoice({ orgId, recurringId: ids.race, scheduledFor: dueDate, now }),
    ]);
    expect(results.filter((r) => r.raised)).toHaveLength(1);
    expect(await invoicesFor("race")).toHaveLength(1);
  });

  test("one left due for months raises one invoice and lands on its own schedule", async () => {
    await recurring("stale", orgId, { nextDueAt: longAgo });
    expect((await raiseDueRecurringInvoicesForOrg(orgId, now)).raised).toBe(1);
    expect((await raiseDueRecurringInvoicesForOrg(orgId, now)).raised).toBe(0);
    expect(await invoicesFor("stale")).toHaveLength(1);
    const rec = await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.stale } });
    expect(rec.nextDueAt.getTime()).toBeGreaterThan(now.getTime());
    expect(rec.nextDueAt.getTime()).toBe(nextScheduledDate(longAgo, "MONTHLY", now).getTime());
    expect(rec.nextDueAt.getTime() - now.getTime()).toBeLessThan(32 * 86_400_000);
  });

  test("the run for every business raises each under its own business", async () => {
    const total = await raiseDueRecurringInvoices(now);
    expect(total.failed).toBe(0);
    const theirs = await invoicesFor("theirs", otherOrgId);
    expect(theirs).toHaveLength(1);
    expect(theirs[0].orgId).toBe(otherOrgId);
    expect(await invoicesFor("theirs", orgId)).toHaveLength(0);
    const theirMain = await prisma.branch.findFirstOrThrow({ where: { orgId: otherOrgId, isDefault: true } });
    expect(theirs[0].branchId).toBe(theirMain.id);
  });

  test("raising by hand still works and counts the next date from today", async () => {
    const result = await raiseRecurringInvoice({ orgId, recurringId: ids.unticked, actorUserId: ids[`user_${orgId}`], now });
    expect(result.raised).toBe(true);
    expect(await invoicesFor("unticked")).toHaveLength(1);
    const rec = await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids.unticked } });
    expect(rec.nextDueAt.getTime()).toBe(advanceRecurringDate(now, "MONTHLY").getTime());
  });

  // Held by the plan's limit: the free plan's ten documents are used.
  const DAY = 86_400_000;
  const free = (plan: "STARTER" | "STANDARD") => prisma.organization.update({ where: { id: orgId }, data: { plan } });
  const fill = async (n: number) => {
    await prisma.systemAuditEvent.deleteMany({ where: { orgId, action: { in: ["QUOTATION_CREATED", "INVOICE_CREATED", "RECURRING_INVOICE_ISSUED"] } } });
    await prisma.systemAuditEvent.createMany({ data: Array.from({ length: n }, (_, i) => ({ orgId, entityType: "Invoice", entityId: `used-${i}`, action: "INVOICE_CREATED" })) });
  };
  const at = (days: number) => new Date(now.getTime() + days * DAY);
  const read = (key: string) => prisma.recurringInvoice.findUniqueOrThrow({ where: { id: ids[key] } });

  test("a weekly one held by the plan's limit raises one for each week it missed, oldest first", async () => {
    // Only this one: the others would take the places left.
    await prisma.recurringInvoice.updateMany({ where: { orgId }, data: { isActive: false } });
    await recurring("held", orgId, { nextDueAt: dueDate, frequency: "WEEKLY" });
    await free("STARTER");
    await fill(10);
    expect(await raiseDueRecurringInvoicesForOrg(orgId, now)).toMatchObject({ raised: 0, skipped: 1 });
    for (let day = 1; day < 22; day += 1) await raiseDueRecurringInvoicesForOrg(orgId, at(day));
    expect(await read("held")).toMatchObject({ heldSince: now, heldUntil: at(21) });

    // Room for two of the four dates: the rest keep waiting.
    await fill(8);
    expect(await raiseDueRecurringInvoicesForOrg(orgId, at(22))).toMatchObject({ raised: 2, skipped: 1 });
    expect((await read("held")).nextDueAt).toEqual(new Date(dueDate.getTime() + 14 * DAY));
    await free("STANDARD");
    expect(await raiseDueRecurringInvoicesForOrg(orgId, at(22))).toMatchObject({ raised: 2, skipped: 0 });
    expect(await read("held")).toMatchObject({ heldSince: null, heldUntil: null, nextDueAt: new Date(dueDate.getTime() + 28 * DAY) });

    const raised = await prisma.invoice.findMany({ where: { orgId, subject: { startsWith: `Retainer held ${stamp}` } }, orderBy: { createdAt: "asc" } });
    expect(raised.map((i) => i.subject?.split(", ")[1])).toEqual(["10 Jun 2026", "17 Jun 2026", "24 Jun 2026", "1 Jul 2026"]);
  });

  const subjects = async (key: string) =>
    (await prisma.invoice.findMany({ where: { orgId, subject: { startsWith: `Retainer ${key} ${stamp}` } }, orderBy: { createdAt: "asc" } })).map((i) => i.subject?.split(", ")[1] ?? "undated");
  const hold = async (key: string, nextDueAt: Date, days: number) => {
    await prisma.recurringInvoice.updateMany({ where: { orgId }, data: { isActive: false } });
    await recurring(key, orgId, { nextDueAt, frequency: "WEEKLY" });
    await free("STARTER");
    await fill(10);
    for (let day = 0; day <= days; day += 1) await raiseDueRecurringInvoicesForOrg(orgId, at(day));
    await free("STANDARD");
  };
  const byHand = (key: string, when: Date) => raiseRecurringInvoice({ orgId, recurringId: ids[key], now: when });

  test("by hand, a held one raises its oldest date, and pressed twice raises nothing more", async () => {
    await hold("hand", dueDate, 7);
    const pressed = await Promise.all([byHand("hand", at(7)), byHand("hand", at(7))]);
    expect(pressed.filter((r) => r.raised)).toHaveLength(1);
    expect((await byHand("hand", new Date(at(7).getTime() + 5000))).raised).toBe(false);
    expect(await subjects("hand")).toEqual(["10 Jun 2026"]);
    // The last date it missed; pressed again at once, no undated extra.
    expect((await byHand("hand", new Date(at(7).getTime() + 60_000))).raised).toBe(true);
    expect((await byHand("hand", new Date(at(7).getTime() + 65_000))).raised).toBe(false);
    expect(await subjects("hand")).toEqual(["10 Jun 2026", "17 Jun 2026"]);
    expect((await read("hand")).nextDueAt).toEqual(new Date(dueDate.getTime() + 14 * DAY));
  });

  test("the button and the daily job at the same moment never bill one date twice", async () => {
    await hold("both", dueDate, 14);
    await Promise.all([raiseDueRecurringInvoicesForOrg(orgId, at(14)), byHand("both", at(14)), raiseDueRecurringInvoicesForOrg(orgId, at(14))]);
    await raiseDueRecurringInvoicesForOrg(orgId, at(14));
    expect((await subjects("both")).sort()).toEqual(["10 Jun 2026", "17 Jun 2026", "24 Jun 2026"]);
  });

  test("weeks missed for another reason add one invoice, not a backlog", async () => {
    // Held two days, then nothing ran for half a year (Invoicing switched off).
    await hold("off", dueDate, 2);
    expect(await raiseDueRecurringInvoicesForOrg(orgId, at(182))).toMatchObject({ raised: 2 });
    expect((await read("off")).nextDueAt.getTime()).toBeGreaterThan(at(182).getTime());

    // The same, with the month already full when it comes back.
    await hold("full", dueDate, 2);
    await free("STARTER");
    await fill(10);
    for (const day of [182, 183]) expect(await raiseDueRecurringInvoicesForOrg(orgId, at(day))).toMatchObject({ raised: 0 });
    await free("STANDARD");
    expect(await raiseDueRecurringInvoicesForOrg(orgId, at(183))).toMatchObject({ raised: 2 });

    // A start date in January, held in June: one for all the weeks before it.
    await hold("january", longAgo, 0);
    expect(await raiseDueRecurringInvoicesForOrg(orgId, at(0))).toMatchObject({ raised: 1 });

    // Never held, and a start year typed wrong: one a run, as before.
    await prisma.recurringInvoice.updateMany({ where: { orgId }, data: { isActive: false } });
    await recurring("typo", orgId, { nextDueAt: new Date("1926-01-05T00:00:00.000Z"), frequency: "WEEKLY" });
    expect(await raiseDueRecurringInvoicesForOrg(orgId, now)).toMatchObject({ raised: 1 });
  });
});
