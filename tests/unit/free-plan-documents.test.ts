import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { recordAudit } from "@/lib/audit/record";
import { invoiceCustomerFixed, quotationCustomerFixed } from "@/lib/billing/document-customer";
import { FREE_MODULES } from "@/lib/billing/free-plan";
import { raiseDueRecurringInvoicesForOrg, raiseRecurringInvoice } from "@/lib/commercial/recurring-invoices";
import { claimDocument, countDocumentsThisMonth, DocumentLimitReached, PLAN_LIMITS } from "@/lib/plan-limits";
import { activityThisMonth } from "@/lib/platform/activity";
import { notificationHref } from "@/lib/notifications/link";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const free = `org_docs_free_${stamp}`;
const busy = `org_docs_busy_${stamp}`;
const paid = `org_docs_paid_${stamp}`;
const orgs = [free, busy, paid];
const LIMIT = PLAN_LIMITS.STARTER.maxDocumentsPerMonth;
const branch: Record<string, string> = {};

const create = (orgId: string, n: number) =>
  prisma.$transaction(async (tx) => {
    await claimDocument(tx, orgId);
    await recordAudit({ orgId, entityType: "Invoice", entityId: `${orgId}-${n}`, action: "INVOICE_CREATED" }, tx);
  });
const invoice = (orgId: string, key: string, data: object = {}) =>
  prisma.invoice.create({ data: { orgId, branchId: branch[orgId], invoiceNumber: `DOC/${key}/${stamp}`, totalAmount: 100, ...data } });

beforeAll(async () => {
  for (const id of orgs) {
    await prisma.organization.create({ data: { id, name: id, slug: id, plan: id === paid ? "STANDARD" : "STARTER" } });
    branch[id] = (await prisma.branch.create({ data: { orgId: id, name: "Main" } })).id;
  }
});

afterAll(async () => {
  await prisma.recurringInvoice.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.invoice.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.quotation.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.client.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.branch.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
  await prisma.$disconnect();
});

describe("the free plan's quotations and invoices", () => {
  test("invoicing is on the free plan, with ten a month; paid plans have no limit", () => {
    expect(FREE_MODULES).toContain("INVOICING");
    expect(LIMIT).toBe(10);
    for (const plan of ["STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"] as const) expect(PLAN_LIMITS[plan].maxDocumentsPerMonth).toBe(Infinity);
  });

  test("two at once cannot both take the last one, and the next is refused in words", async () => {
    // Last month's do not count.
    await prisma.systemAuditEvent.create({ data: { orgId: free, entityType: "Invoice", entityId: "old", action: "INVOICE_CREATED", createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    for (let n = 1; n < LIMIT; n += 1) await create(free, n);
    const last = await Promise.allSettled([create(free, 90), create(free, 91), create(free, 92)]);
    expect(last.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await countDocumentsThisMonth(free)).toBe(LIMIT);
    const refused = await create(free, 93).catch((e) => e);
    expect(refused).toBeInstanceOf(DocumentLimitReached);
    expect(refused.message).toContain("10 quotations and invoices a month");
  });

  test("two that each add a client first do not block each other", async () => {
    const withClient = (n: number) =>
      prisma.$transaction(async (tx) => {
        await tx.client.create({ data: { orgId: busy, fullName: `C${n}`, phone: `${n}${stamp}` } as never });
        await new Promise((done) => setTimeout(done, 200));
        await claimDocument(tx, busy);
      });
    expect((await Promise.allSettled([withClient(1), withClient(2)])).map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  });

  test("a paid plan is never refused", async () => {
    for (let n = 0; n < LIMIT + 3; n += 1) await create(paid, n);
    expect(await countDocumentsThisMonth(paid)).toBe(LIMIT + 3);
  });

  test("a recurring invoice with no room left waits, and keeps its date", async () => {
    const client = await prisma.client.create({ data: { orgId: free, fullName: "Ann", phone: `07${stamp}`.slice(0, 12) } as never });
    const user = await prisma.user.create({ data: { orgId: free, name: "Admin", email: `docs-${stamp}@test.local`, role: "ADMIN" } as never });
    const due = new Date(Date.now() - 86_400_000);
    const rec = await prisma.recurringInvoice.create({
      data: {
        orgId: free, branchId: branch[free], clientId: client.id, createdById: user.id, subject: "Retainer", frequency: "MONTHLY",
        currency: "UGX", nextDueAt: due, autoIssue: true, isActive: true,
        items: { create: [{ description: "Retainer", quantity: 1, unitPrice: 100, lineTotal: 100 }] },
      } as never,
    });
    expect(await raiseRecurringInvoice({ orgId: free, recurringId: rec.id, scheduledFor: due })).toMatchObject({ raised: false, reason: "plan-limit" });
    expect((await prisma.recurringInvoice.findUniqueOrThrow({ where: { id: rec.id } })).nextDueAt).toEqual(due);
    expect(await prisma.invoice.count({ where: { orgId: free } })).toBe(0);

    // The daily job tells the administrator, once for that date; not a person
    // who cannot see the plan.
    const ops = await prisma.user.create({ data: { orgId: free, name: "Ops", email: `docs-ops-${stamp}@test.local`, role: "OPS" } as never });
    const alerts = () => prisma.notification.findMany({ where: { orgId: free } });
    expect(await raiseDueRecurringInvoicesForOrg(free)).toMatchObject({ due: 1, raised: 0, skipped: 1, failed: 0 });
    await raiseDueRecurringInvoicesForOrg(free);
    const sent = await alerts();
    expect(sent.map((n) => n.userId)).toEqual([user.id]);
    expect(sent[0]).toMatchObject({ type: "BILLING", title: "A recurring invoice is waiting" });
    expect(sent[0].message).toContain("Ann (Retainer)");
    expect(notificationHref(sent[0], { id: user.id, role: "ADMIN", permissions: [] }, new Set(["INVOICING"]))).toBe("/settings/billing");
    // With room again it is raised, and nothing more is said.
    await prisma.organization.update({ where: { id: free }, data: { plan: "STANDARD" } });
    expect(await raiseDueRecurringInvoicesForOrg(free)).toMatchObject({ raised: 1 });
    expect(await alerts()).toHaveLength(1);
    // Still waiting in a new month: told again, and a weekly one says what it misses.
    await prisma.organization.update({ where: { id: free }, data: { plan: "STARTER" } });
    await prisma.recurringInvoice.update({ where: { id: rec.id }, data: { nextDueAt: new Date(Date.now() - 60 * 86_400_000), frequency: "WEEKLY" } });
    await raiseDueRecurringInvoicesForOrg(free);
    expect(await alerts()).toHaveLength(1);
    await prisma.systemAuditEvent.updateMany({ where: { orgId: free, action: "RECURRING_INVOICE_WAITING" }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    await raiseDueRecurringInvoicesForOrg(free);
    const again = await alerts();
    expect(again).toHaveLength(2);
    expect(again.filter((n) => n.message.includes("an invoice for each week it waits"))).toHaveLength(1);

    await prisma.notification.deleteMany({ where: { orgId: free } });
    await prisma.payment.deleteMany({ where: { orgId: free } });
    await prisma.invoice.deleteMany({ where: { orgId: free } });
    await prisma.user.delete({ where: { id: ops.id } });
    await prisma.recurringInvoice.deleteMany({ where: { orgId: free } });
    await prisma.user.deleteMany({ where: { orgId: free } });
  });

  test("the customer on a document is fixed once sent or paid, on the free plan only", async () => {
    const draft = await invoice(busy, "new");
    expect(await invoiceCustomerFixed(busy, draft.id)).toBeNull();
    await recordAudit({ orgId: busy, entityType: "Invoice", entityId: draft.id, action: "INVOICE_SENT" });
    expect(await invoiceCustomerFixed(busy, draft.id)).toContain("no longer be changed");
    expect(await invoiceCustomerFixed(busy, (await invoice(busy, "part", { paidAmount: 10 })).id)).toContain("no longer be changed");
    const converted = await invoice(busy, "converted");
    await prisma.quotation.create({ data: { orgId: busy, branchId: branch[busy], quoteNumber: `QCONV/${stamp}`, status: "ACCEPTED", convertedToInvoiceId: converted.id } });
    expect(await invoiceCustomerFixed(busy, converted.id)).toContain("no longer be changed");
    expect(await invoiceCustomerFixed(paid, (await invoice(paid, "paid", { paidAmount: 100, status: "PAID" })).id)).toBeNull();

    expect(await quotationCustomerFixed(busy, { status: "DRAFT" })).toBeNull();
    expect(await quotationCustomerFixed(busy, { status: "SENT" })).toContain("no longer be changed");
    expect(await quotationCustomerFixed(paid, { status: "SENT" })).toBeNull();
  });

  test("the platform's activity counts documents, so a business without repairs is not at zero", async () => {
    await prisma.quotation.create({ data: { orgId: busy, branchId: branch[busy], quoteNumber: `QDOC/${stamp}` } });
    const activity = await activityThisMonth();
    expect(activity.get(busy)).toBe(5);
    expect(activity.get(free)).toBeUndefined();
  });

  test("every way a document is raised by hand or by schedule takes its place first", () => {
    for (const file of ["lib/sales/quotation-service.ts", "app/(app)/documents/invoices/page.tsx", "lib/commercial/recurring-invoices.ts"]) {
      const text = readFileSync(file, "utf8");
      expect(text.indexOf("await claimDocument(tx, orgId)")).toBeGreaterThan(0);
      expect(text.indexOf("await claimDocument(tx, orgId)")).toBeLessThan(text.search(/tx\.(quotation|invoice)\.create\(/));
    }
  });
});
