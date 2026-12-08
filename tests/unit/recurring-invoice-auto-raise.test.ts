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
});
