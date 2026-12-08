/**
 * Second review, batch 11 (2026-12-08): branch rules for leads (87), the
 * outbox (90) and the books pages (98).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { outboxBranchWhere } from "@/lib/communications/outbox-scope";
import { WHOLE_BUSINESS_STATEMENTS, wholeBusinessBooksClosed } from "@/lib/finance/branch-books";
import { loadProfitAndLoss } from "@/lib/finance/statement-figures";
import { loadVatFigures } from "@/lib/finance/vat";
import { assigneeBranch } from "@/lib/leads/assignee-branch";
import { handOverOpenWork } from "@/lib/users/handover";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let main = "";
let east = "";
let n = 0;
const src = (f: string) => readFileSync(f, "utf8");
const when = new Date("2031-03-10T10:00:00Z");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "b11-branches")).id;
  main = await mainBranch(db, orgId);
  east = (await db.branch.create({ data: { orgId, name: "East" } as never })).id;
});
afterAll(teardownTestDb);

const userOn = async (role: string, branchId: string | null) => {
  const u = await createUser(db, orgId, { role });
  if (branchId) await db.user.update({ where: { id: u.id }, data: { branchId } });
  return u.id;
};

test("finding 87: a lead goes to the branch of someone limited to one, and stays put for anyone else", async () => {
  expect(await assigneeBranch(db, orgId, await userOn("SALES", east))).toBe(east);
  expect(await assigneeBranch(db, orgId, await userOn("ADMIN", east))).toBeNull();
  expect(await assigneeBranch(db, orgId, await userOn("SALES", null))).toBeNull();
  expect(await assigneeBranch(db, (await createOrg(db, "b11-other")).id, await userOn("SALES", east))).toBeNull();
  expect(await assigneeBranch(db, orgId, null)).toBeNull();
});

test("finding 87: handing over open leads moves them to the new owner's branch", async () => {
  const from = await userOn("SALES", main);
  const to = await userOn("SALES", east);
  const lead = await db.lead.create({ data: { orgId, branchId: main, fullName: "Lead", phone: `0700${n++}`, assignedToId: from, status: "NEW" } as never });
  await db.$transaction((tx) => handOverOpenWork(tx, { orgId, fromId: from, toId: to, byId: from }));
  const after = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect(after.assignedToId).toBe(to);
  expect(after.branchId).toBe(east);
});

test("finding 87: lead create and edit move the lead and write it down", () => {
  const s = src("app/(app)/sales/actions.ts");
  expect(s).toContain("(await assigneeBranch(prisma, orgId, parsed.data.assignedToId)) ?? (await branchForNewRecord(");
  expect(s).toContain("...(branchMove ? { branchId: branchMove } : {})");
  expect(s).toContain('action: "LEAD_BRANCH_MOVED"');
});

test("finding 90: the outbox shows a branch-limited person their branch's messages only", async () => {
  const invoice = async (branchId: string) =>
    (await db.invoice.create({ data: { orgId, branchId, invoiceNumber: `B11-${Date.now()}-${n++}`, totalAmount: 100, status: "ISSUED" } as never })).id;
  const message = (extra: Record<string, unknown>) =>
    db.outboundMessage.create({ data: { orgId, channel: "WHATSAPP", type: "JOB_STATUS_UPDATE", to: "+256700000000", body: "Hi", status: "FAILED", ...extra } as never });
  const onMain = await message({ invoiceId: await invoice(main) });
  const onEast = await message({ invoiceId: await invoice(east) });
  const loose = await message({});

  const seen = async (user: { role: string; branchId: string | null }) =>
    (await db.outboundMessage.findMany({ where: { orgId, AND: [outboxBranchWhere(user)] }, select: { id: true } })).map((m) => m.id);
  const eastSees = await seen({ role: "OPS", branchId: east });
  expect(eastSees).toContain(onEast.id);
  expect(eastSees).not.toContain(onMain.id);
  expect(eastSees).not.toContain(loose.id);
  const adminSees = await seen({ role: "ADMIN", branchId: east });
  expect(adminSees).toEqual(expect.arrayContaining([onMain.id, onEast.id, loose.id]));

  const page = src("app/(app)/settings/notifications/outbox/page.tsx");
  expect(page.match(/messageInScope\(user, orgId, id\)/g)?.length).toBe(2);
  expect(page).toContain("where: scope,");
});

test("finding 98: VAT and profit can cover one branch; the ledger is left out of a branch's profit", async () => {
  const paidInvoice = (branchId: string, tax: number) =>
    db.invoice.create({
      data: {
        orgId, branchId, invoiceNumber: `B11-V-${Date.now()}-${n++}`, status: "PAID", paidAt: when, totalAmount: 1_180, paidAmount: 1_180, currency: "UGX",
        lines: { create: [{ orgId, description: "Item", quantity: 1, unitPrice: 1_000, taxAmount: tax, lineTotal: 1_180 }] },
      } as never,
    });
  await paidInvoice(main, 180);
  await paidInvoice(east, 90);
  const range = { from: new Date("2031-03-01T00:00:00Z"), to: new Date("2031-03-31T23:59:59Z") };
  expect((await loadVatFigures({ orgId, baseCurrency: "UGX", ...range, branchId: east })).invoices.vat).toBe(90);
  expect((await loadVatFigures({ orgId, baseCurrency: "UGX", ...range })).invoices.vat).toBe(270);

  const period = { current: { start: range.from, end: range.to }, prior: { start: new Date("2031-02-01T00:00:00Z"), end: new Date("2031-02-28T23:59:59Z") } };
  const branch = await loadProfitAndLoss({ orgId, baseCurrency: "UGX", period, branchId: east });
  expect(branch.ledgerShown).toBe(false);
  expect(branch.revenues).toEqual([]);
  expect((await loadProfitAndLoss({ orgId, baseCurrency: "UGX", period })).ledgerShown).toBe(true);
}, 60_000);

test("finding 98: the trial balance and balance sheet are closed to branch-limited staff", () => {
  expect(wholeBusinessBooksClosed({ role: "FINANCE", branchId: east })).toBe(true);
  expect(wholeBusinessBooksClosed({ role: "ADMIN", branchId: east })).toBe(false);
  expect(wholeBusinessBooksClosed({ role: "FINANCE", branchId: null })).toBe(false);
  expect([...WHOLE_BUSINESS_STATEMENTS]).toEqual(["trial-balance", "balance-sheet"]);
  for (const f of ["app/(app)/finance/reports/trial-balance/page.tsx", "app/(app)/finance/reports/balance-sheet/page.tsx"]) {
    expect(src(f)).toContain("if (wholeBusinessBooksClosed(user)) redirect(");
  }
  const exp = src("app/api/finance/statements/export/route.ts");
  expect(exp).toContain("wholeBusinessBooksClosed(user)");
  expect(exp.match(/ctx\.branch\.limited \? ctx\.branch\.where\.branchId/g)?.length).toBe(2);
  expect(src("app/(app)/finance/reports/vat/page.tsx")).toContain("branchId: view.where.branchId ?? null");
  expect(src("app/(app)/finance/reports/pl/page.tsx")).toContain("loadProfitAndLoss({ orgId, baseCurrency: currency, period, branchId })");
});
