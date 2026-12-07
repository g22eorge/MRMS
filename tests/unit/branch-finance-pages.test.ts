/**
 * ADR-012 for the finance home, cash flow, aged receivables and Targets
 * (owner's decisions of 2026-12-07): a staff member limited to a branch gets
 * that branch's figures only; an administrator gets every branch, or the one
 * picked. Bank activity stays the whole business's. On Targets, a limited
 * person sees their branch's people's targets and those not tied to a person,
 * and cannot change another branch's person's target.
 *
 * Against the scratch database. Run this file on its own (bun test <file>):
 * the module mocks below are process-global.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

let orgId = "";
let northId = "";
let southId = "";
let adminId = "";
let managerId = "";
let northSellerId = "";
let southSellerId = "";
const userIds: string[] = [];

let viewer: { id: string; role: string; branchId: string | null } = { id: "", role: "ADMIN", branchId: null };
const sessionUser = () => ({ ...viewer, orgId, accessMode: "FULL", permissions: [] as string[], email: "x@test.local", name: "T" });

mock.module("@/lib/session", () => ({
  getCurrentUserRoleOptional: async () => ({ session: {}, user: sessionUser() }),
  getCurrentUserRole: async () => ({ session: {}, user: sessionUser() }),
  requireSession: async () => ({ user: sessionUser() }),
  getSession: async () => ({ user: sessionUser() }),
}));
mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({
    user: sessionUser(),
    orgId,
    org: { name: "Branch Finance Org", baseCurrency: "UGX", timezone: "Africa/Kampala", access: { isSuspended: false } },
  }),
}));
mock.module("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
type Handler = (request: never) => Promise<Response>;
let statements: Handler;

const stamp = `${Date.now()}`;
const inMonth = new Date("2026-11-10T09:00:00Z");
const pastDue = new Date("2026-10-01T09:00:00Z");
const NORTH = { invoice: 100000, paid: 40000, expense: 7000 };
const SOUTH = { invoice: 300000, paid: 90000, expense: 11000 };
const targetIds = { north: "", south: "", company: "", northBranch: "", southBranch: "", department: "" };
let departmentId = "";

const admin = () => { viewer = { id: adminId, role: "ADMIN", branchId: null }; };
const limitedNorth = () => { viewer = { id: managerId, role: "MANAGER", branchId: northId }; };

async function csvFile(url: string) {
  const res = await statements(new NextRequest(`http://localhost${url}`) as never);
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  const lines = text.replace(/^﻿/, "").split("\r\n");
  const blank = lines.indexOf("");
  const about = Object.fromEntries(lines.slice(0, blank).map((l) => [l.slice(0, l.indexOf(",")), l.slice(l.indexOf(",") + 1)]));
  return { status: res.status, text, about };
}

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "branch-finance")).id;
  northId = (await db.branch.create({ data: { orgId, name: "North", isDefault: true } })).id;
  southId = (await db.branch.create({ data: { orgId, name: "South" } })).id;
  adminId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  managerId = (await createUser(db, orgId, { role: "MANAGER" })).id;
  northSellerId = (await createUser(db, orgId, { role: "SALES" })).id;
  southSellerId = (await createUser(db, orgId, { role: "SALES" })).id;
  userIds.push(adminId, managerId, northSellerId, southSellerId);
  await db.user.update({ where: { id: managerId }, data: { branchId: northId } });
  await db.user.update({ where: { id: northSellerId }, data: { branchId: northId } });
  await db.user.update({ where: { id: southSellerId }, data: { branchId: southId } });

  for (const [tag, branchId, money] of [["N", northId, NORTH], ["S", southId, SOUTH]] as const) {
    const client = await db.client.create({ data: { orgId, fullName: `BFP Client ${tag} ${stamp}`, phone: `+2567000${tag === "N" ? 1 : 2}${stamp.slice(-4)}` } as never });
    const invoice = await db.invoice.create({
      data: {
        orgId, branchId, clientId: client.id, invoiceNumber: `BFP-INV-${tag}-${stamp}`,
        totalAmount: money.invoice, paidAmount: money.paid, issuedAt: pastDue, dueDate: pastDue, status: "ISSUED",
      } as never,
    });
    await db.payment.create({
      data: { orgId, branchId, invoiceId: invoice.id, amount: money.paid, method: "CASH", reference: `BFP-PAY-${tag}-${stamp}`, receivedAt: inMonth } as never,
    });
    await db.expense.create({
      data: {
        orgId, branchId, expenseNumber: `BFP-EXP-${tag}-${stamp}`, category: "RENT", description: `Rent ${tag}`,
        amount: money.expense, paidAmount: money.expense, paidAt: inMonth, method: "CASH", createdById: adminId,
      } as never,
    });
  }

  const target = { orgId, metric: "REVENUE" as const, period: "MONTHLY", periodLabel: "2026-11", targetValue: 1000 };
  targetIds.north = (await db.salesTarget.create({ data: { ...target, entityType: "USER", userId: northSellerId } })).id;
  targetIds.south = (await db.salesTarget.create({ data: { ...target, entityType: "USER", userId: southSellerId } })).id;
  targetIds.company = (await db.salesTarget.create({ data: { ...target, entityType: "COMPANY" } })).id;
  targetIds.northBranch = (await db.salesTarget.create({ data: { ...target, entityType: "BRANCH", branchId: northId } })).id;
  targetIds.southBranch = (await db.salesTarget.create({ data: { ...target, entityType: "BRANCH", branchId: southId } })).id;
  departmentId = (await db.department.create({ data: { orgId, name: `BFP Team ${stamp}`, code: `BFP${stamp}` } as never })).id;
  targetIds.department = (await db.salesTarget.create({ data: { ...target, entityType: "DEPARTMENT", departmentId } })).id;

  ({ GET: statements } = (await import("../../app/api/finance/statements/export/route")) as unknown as { GET: Handler });
});

afterAll(async () => {
  await db.salesTarget.deleteMany({ where: { orgId } });
  await db.department.deleteMany({ where: { orgId } });
  await db.payment.deleteMany({ where: { orgId } });
  await db.invoice.deleteMany({ where: { orgId } });
  await db.expense.deleteMany({ where: { orgId } });
  await db.client.deleteMany({ where: { orgId } });
  await db.user.updateMany({ where: { id: { in: userIds } }, data: { branchId: null } });
  await db.branch.deleteMany({ where: { orgId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.organization.deleteMany({ where: { id: orgId } });
  await teardownTestDb();
});

describe("aged receivables", () => {
  test("one branch holds that branch's invoices only; no branch holds both", async () => {
    const { loadAgedReceivables } = await import("@/lib/finance/aged-receivables");
    const asAt = new Date("2026-12-07T09:00:00Z");
    const north = await loadAgedReceivables({ orgId, baseCurrency: "UGX", asAt, branchId: northId });
    expect(north.totals.total).toBe(NORTH.invoice - NORTH.paid);
    expect(north.rows.map((r) => r.client)).toEqual([`BFP Client N ${stamp}`]);
    const all = await loadAgedReceivables({ orgId, baseCurrency: "UGX", asAt });
    expect(all.totals.total).toBe(NORTH.invoice - NORTH.paid + SOUTH.invoice - SOUTH.paid);
  });

  test("the download follows the branch and says which", async () => {
    limitedNorth();
    // A picked branch never widens a limit.
    const limited = await csvFile(`/api/finance/statements/export?type=aged-receivables&branch=${southId}`);
    expect(limited.status).toBe(200);
    expect(limited.about.Branch).toBe("North");
    expect(limited.text).toContain(`BFP Client N ${stamp}`);
    expect(limited.text).not.toContain(`BFP Client S ${stamp}`);

    admin();
    const picked = await csvFile(`/api/finance/statements/export?type=aged-receivables&branch=${southId}`);
    expect(picked.about.Branch).toBe("South");
    expect(picked.text).toContain(`BFP Client S ${stamp}`);
    expect(picked.text).not.toContain(`BFP Client N ${stamp}`);

    const every = await csvFile("/api/finance/statements/export?type=aged-receivables");
    expect(every.about.Branch).toBeUndefined();
    expect(every.text).toContain(`BFP Client N ${stamp}`);
    expect(every.text).toContain(`BFP Client S ${stamp}`);
  });
});

describe("finance home figures", () => {
  test("money in, expenses and overdue invoices follow the branch", async () => {
    const r = await import("@/lib/finance/reconciliation");
    const start = new Date("2026-11-01T00:00:00Z");
    const range = { start, end: new Date("2026-11-30T23:59:59Z") };

    const northIn = r.bucketCashCollections(await r.loadCashCollectionRows({ orgId, start, branchId: northId }), "UGX", range);
    expect(northIn.total).toBe(NORTH.paid);
    const allIn = r.bucketCashCollections(await r.loadCashCollectionRows({ orgId, start }), "UGX", range);
    expect(allIn.total).toBe(NORTH.paid + SOUTH.paid);

    expect(r.bucketExpenses(await r.loadExpenseRows({ orgId, start, branchId: northId }), "UGX", range)).toBe(NORTH.expense);
    expect(r.bucketExpenses(await r.loadExpenseRows({ orgId, start }), "UGX", range)).toBe(NORTH.expense + SOUTH.expense);

    const now = new Date("2026-12-07T09:00:00Z");
    expect(await r.loadOverdueInvoiceTotals({ orgId, baseCurrency: "UGX", now, branchId: northId }))
      .toEqual({ total: NORTH.invoice - NORTH.paid, count: 1 });
    expect((await r.loadOverdueInvoiceTotals({ orgId, baseCurrency: "UGX", now })).count).toBe(2);
  });
});

describe("cash flow", () => {
  test("the loader leaves out another branch's payment and expense, and marks the bank as whole business", async () => {
    const { loadCashFlow } = await import("@/lib/finance/statement-figures");
    const { statementPeriod } = await import("@/lib/date-ranges");
    const period = statementPeriod(2026, 11, "month", "Africa/Kampala");

    const north = await loadCashFlow({ orgId, baseCurrency: "UGX", period, branchId: northId });
    expect(north.invoicePaymentsTotal).toBe(NORTH.paid);
    expect(north.expensesTotal).toBe(NORTH.expense);
    expect(north.bankIsWholeBusiness).toBe(true);

    const all = await loadCashFlow({ orgId, baseCurrency: "UGX", period });
    expect(all.invoicePaymentsTotal).toBe(NORTH.paid + SOUTH.paid);
    expect(all.expensesTotal).toBe(NORTH.expense + SOUTH.expense);
    expect(all.bankIsWholeBusiness).toBe(false);
  });

  test("the download follows the branch and says which", async () => {
    limitedNorth();
    const limited = await csvFile("/api/finance/statements/export?type=cash-flow&year=2026&month=11&mode=month");
    expect(limited.about.Branch).toBe("North");
    expect(limited.text).toContain(`Repair invoice receipts,${NORTH.paid}`);
    // Expense types in words, as on the page.
    expect(limited.text).toContain(`Expenses by type,Rent,${NORTH.expense}`);

    admin();
    const every = await csvFile("/api/finance/statements/export?type=cash-flow&year=2026&month=11&mode=month");
    expect(every.about.Branch).toBeUndefined();
    expect(every.text).toContain(`Repair invoice receipts,${NORTH.paid + SOUTH.paid}`);
  });

  test("the statements outside the brief stay whole business", async () => {
    limitedNorth();
    const pl = await csvFile("/api/finance/statements/export?type=profit-and-loss&year=2026&month=11&mode=month");
    expect(pl.status).toBe(200);
    expect(pl.about.Branch).toBeUndefined();
  });
});

describe("targets", () => {
  test("a limited person sees their own branch's targets and the whole-business ones only", async () => {
    const { targetBranchWhere } = await import("@/lib/targets/branch-scope");
    const seen = async (user: { role: string; branchId: string | null }) =>
      (await db.salesTarget.findMany({ where: { orgId, ...targetBranchWhere(user) }, select: { id: true } })).map((t) => t.id).sort();

    // Not South's person, and not South's branch target; the team target has no branch, so it is whole business.
    expect(await seen({ role: "MANAGER", branchId: northId }))
      .toEqual([targetIds.north, targetIds.company, targetIds.northBranch, targetIds.department].sort());
    expect(await seen({ role: "ADMIN", branchId: null })).toEqual(Object.values(targetIds).sort());
    // Staff with no branch see everything, and an administrator's own branch never limits them.
    expect(await seen({ role: "MANAGER", branchId: null })).toHaveLength(6);
    expect(await seen({ role: "ADMIN", branchId: southId })).toHaveLength(6);
  });

  test("a limited person cannot change or delete another branch's person's target; an administrator can", async () => {
    const actions = await import("../../app/(app)/targets/actions");
    limitedNorth();
    await expect(actions.updateTargetActual(targetIds.south, 500)).rejects.toThrow("Target not found");
    await expect(actions.deleteTarget(targetIds.south)).rejects.toThrow("Target not found");
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.south }, select: { actualValue: true } }))?.actualValue).toBe(0);

    // Setting a target for another branch's person is refused too.
    await expect(actions.setTarget({
      entityType: "USER", userId: southSellerId, metric: "REVENUE", period: "MONTHLY", periodLabel: "2026-11", targetValue: 5,
    })).rejects.toThrow("User not found");
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.south }, select: { targetValue: true } }))?.targetValue).toBe(1000);

    // Another branch's branch target: hidden, so not theirs to change, and not theirs to set.
    await expect(actions.updateTargetActual(targetIds.southBranch, 5)).rejects.toThrow("Target not found");
    await expect(actions.setTarget({
      entityType: "BRANCH", branchId: southId, metric: "REVENUE", period: "MONTHLY", periodLabel: "2026-11", targetValue: 5,
    })).rejects.toThrow("Branch not found");
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.southBranch }, select: { targetValue: true } }))?.targetValue).toBe(1000);

    // Their own branch's branch target is theirs to set; with no branch sent it goes on theirs.
    await actions.setTarget({ entityType: "BRANCH", branchId: northId, metric: "REVENUE", period: "MONTHLY", periodLabel: "2026-11", targetValue: 2000 });
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.northBranch }, select: { targetValue: true } }))?.targetValue).toBe(2000);
    await actions.setTarget({ entityType: "BRANCH", metric: "REVENUE", period: "MONTHLY", periodLabel: "2026-11", targetValue: 2500 });
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.northBranch }, select: { targetValue: true } }))?.targetValue).toBe(2500);

    // Their own branch's person, and a target with no person, are theirs to change.
    await actions.updateTargetActual(targetIds.north, 250);
    await actions.updateTargetActual(targetIds.company, 300);
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.north }, select: { actualValue: true } }))?.actualValue).toBe(250);

    admin();
    await actions.setTarget({ entityType: "BRANCH", branchId: southId, metric: "REVENUE", period: "MONTHLY", periodLabel: "2026-11", targetValue: 3000 });
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.southBranch }, select: { targetValue: true } }))?.targetValue).toBe(3000);
    await actions.updateTargetActual(targetIds.south, 400);
    expect((await db.salesTarget.findUnique({ where: { id: targetIds.south }, select: { actualValue: true } }))?.actualValue).toBe(400);
  });
});
