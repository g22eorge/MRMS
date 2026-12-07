/**
 * ADR-012 for the Dashboard, Reports and the spreadsheet downloads: a staff
 * member limited to a branch gets that branch's rows only; an administrator
 * (or staff with no branch) gets every branch, or the one picked with
 * ?branch=<id>. A picked id never widens a limit.
 *
 * The downloads are asked for through their real route handlers against the
 * scratch database, with the session stubbed the way csv-exports.test.ts and
 * list-exports.test.ts do it. Run this file on its own (bun test <file>): the
 * module mocks below are process-global.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

let orgId = "";
let otherOrgId = "";
let northId = "";
let southId = "";
let otherBranchId = "";
let adminId = "";
let managerId = "";
const userIds: string[] = [];

// Who is signed in: changed per test.
let viewer: { id: string; role: string; branchId: string | null } = { id: "", role: "ADMIN", branchId: null };
const sessionUser = () => ({ ...viewer, orgId, accessMode: "FULL", permissions: [] as string[], email: "x@test.local", name: "T" });

// The session stub, as in csv-exports.test.ts.
mock.module("@/lib/session", () => ({
  getCurrentUserRoleOptional: async () => ({ session: {}, user: sessionUser() }),
  getCurrentUserRole: async () => ({ session: {}, user: sessionUser() }),
  requireSession: async () => ({ user: sessionUser() }),
  getSession: async () => ({ user: sessionUser() }),
}));

mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({ user: sessionUser(), orgId, org: { name: "Branch Org", baseCurrency: "UGX", timezone: "Africa/Kampala" } }),
}));
mock.module("@/lib/module-access", () => ({
  apiModuleDenied: async () => null,
  getOrgModules: async () => new Set(["JOBS", "INVENTORY", "INVOICING", "PURCHASE_ORDERS", "REPORTS"]),
  OrgModule: { JOBS: "JOBS", INVENTORY: "INVENTORY", INVOICING: "INVOICING", PURCHASE_ORDERS: "PURCHASE_ORDERS", REPORTS: "REPORTS" },
}));

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
type Handler = (request: never) => Promise<Response>;
let reports: Handler;
let lists: Handler;

const stamp = `${Date.now()}`;
const MONTH = "2026-11";
const inMonth = new Date("2026-11-10T09:00:00Z");

async function file(handler: Handler, url: string) {
  const res = await handler(new NextRequest(`http://localhost${url}`) as never);
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  const lines = text.replace(/^﻿/, "").split("\r\n");
  const blank = lines.indexOf("");
  const about = Object.fromEntries(lines.slice(0, blank).map((l) => [l.slice(0, l.indexOf(",")), l.slice(l.indexOf(",") + 1)]));
  return { status: res.status, text, about };
}

const admin = () => { viewer = { id: adminId, role: "ADMIN", branchId: null }; };
const limitedNorth = () => { viewer = { id: managerId, role: "MANAGER", branchId: northId }; };

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "branch-reports")).id;
  await db.organization.update({ where: { id: orgId }, data: { name: "Branch Org" } });
  otherOrgId = (await createOrg(db, "branch-reports-other")).id;
  northId = (await db.branch.create({ data: { orgId, name: "North", isDefault: true } })).id;
  southId = (await db.branch.create({ data: { orgId, name: "South" } })).id;
  otherBranchId = (await db.branch.create({ data: { orgId: otherOrgId, name: "Elsewhere" } })).id;
  adminId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  managerId = (await createUser(db, orgId, { role: "MANAGER" })).id;
  await db.user.update({ where: { id: managerId }, data: { branchId: northId } });
  userIds.push(adminId, managerId);

  for (const [tag, branchId, total] of [["N", northId, 100000], ["S", southId, 200000]] as const) {
    const invoice = await db.invoice.create({
      data: { orgId, branchId, invoiceNumber: `BRR-INV-${tag}-${stamp}`, totalAmount: total, issuedAt: inMonth, status: "ISSUED" } as never,
    });
    await db.payment.create({
      data: { orgId, branchId, invoiceId: invoice.id, amount: total / 2, method: "CASH", reference: `BRR-PAY-${tag}-${stamp}`, receivedAt: inMonth } as never,
    });
    await db.expense.create({
      data: { orgId, branchId, expenseNumber: `BRR-EXP-${tag}-${stamp}`, category: "RENT", description: `Rent ${tag}`, amount: total / 4, paidAmount: total / 4, paidAt: inMonth, method: "CASH", createdById: adminId } as never,
    });
  }

  ({ GET: reports } = (await import("../../app/api/reports/export/route")) as unknown as { GET: Handler });
  ({ GET: lists } = (await import("../../app/api/lists/export/route")) as unknown as { GET: Handler });
});

afterAll(async () => {
  await db.payment.deleteMany({ where: { orgId } });
  await db.invoice.deleteMany({ where: { orgId } });
  await db.expense.deleteMany({ where: { orgId } });
  await db.user.updateMany({ where: { id: { in: userIds } }, data: { branchId: null } });
  await db.branch.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await teardownTestDb();
});

/** Which of the north (N) and south (S) rows a file holds. */
function tags(text: string, prefix: string): string[] {
  return ["N", "S"].filter((tag) => text.includes(`${prefix}-${tag}-${stamp}`));
}

const DOWNLOADS: Array<[name: string, handler: () => Handler, url: string, prefix: string]> = [
  ["invoices", () => reports, `/api/reports/export?type=invoices&month=${MONTH}`, "BRR-INV"],
  ["expenses", () => reports, `/api/reports/export?type=expenses&month=${MONTH}`, "BRR-EXP"],
  ["payments", () => lists, "/api/lists/export?type=payments", "BRR-PAY"],
];

describe("downloads follow the branch", () => {
  for (const [name, handler, url, prefix] of DOWNLOADS) {
    test(`${name}: a person limited to a branch gets their branch's rows only`, async () => {
      limitedNorth();
      const f = await file(handler(), url);
      expect(f.status).toBe(200);
      expect(tags(f.text, prefix)).toEqual(["N"]);
      expect(f.about.Branch).toBe("North");
    });

    test(`${name}: an administrator gets every branch, and no Branch line`, async () => {
      admin();
      const f = await file(handler(), url);
      expect(f.status).toBe(200);
      expect(tags(f.text, prefix)).toEqual(["N", "S"]);
      expect(f.about.Branch).toBeUndefined();
    });

    test(`${name}: an administrator who picks a branch gets that branch`, async () => {
      admin();
      const f = await file(handler(), `${url}&branch=${southId}`);
      expect(tags(f.text, prefix)).toEqual(["S"]);
      expect(f.about.Branch).toBe("South");
    });

    test(`${name}: a limited person who asks for another branch still gets their own`, async () => {
      limitedNorth();
      const f = await file(handler(), `${url}&branch=${southId}`);
      expect(tags(f.text, prefix)).toEqual(["N"]);
      expect(f.about.Branch).toBe("North");
    });

    test(`${name}: another business's branch id, or a made-up one, means all branches`, async () => {
      admin();
      for (const id of [otherBranchId, "no-such-branch"]) {
        const f = await file(handler(), `${url}&branch=${id}`);
        expect(tags(f.text, prefix)).toEqual(["N", "S"]);
        expect(f.about.Branch).toBeUndefined();
      }
    });
  }

  test("shared lists stay whole-business: stock levels carry no Branch line, even with a branch picked", async () => {
    admin();
    const f = await file(reports, `/api/reports/export?type=inventory-stock&branch=${southId}`);
    expect(f.status).toBe(200);
    expect(f.about.Branch).toBeUndefined();
  });
});

describe("the Dashboard and Reports read the branch, as written", () => {
  const dashboard = readFileSync("app/(app)/dashboard/page.tsx", "utf8");
  const reportsPage = readFileSync("app/(app)/reports/page.tsx", "utf8");
  const view = readFileSync("lib/reports/branch-view.ts", "utf8");

  test("the shared view checks the picked id against the business's branches and uses branchWhere", () => {
    expect(view).toContain("branchWhere(user, found?.id ?? null)");
    expect(view).toContain("branchWhere(user)");
    expect(view).toMatch(/prisma\.branch\.findMany\(\{\s*where: \{ orgId \},/);
  });

  test("the dashboard reads ?branch= into the view and passes the condition to every section", () => {
    expect(readFileSync("app/(app)/dashboard/sections/data.ts", "utf8")).toContain("branch?: string;");
    expect(dashboard).toContain("resolveBranchView(orgId, user, filters.branch)");
    expect(dashboard).toContain("const branch = branchView.where;");
    const sections = [...dashboard.matchAll(/<(\w+Dashboard)\b[^>]*\/>/g)];
    expect(sections.length).toBeGreaterThan(10);
    for (const [tag, name] of sections) {
      expect({ name, passesBranch: tag.includes("branch={branch}") }).toEqual({ name, passesBranch: true });
    }
  });

  test("reports reads ?branch=, passes it to the view, and keeps it on its branch downloads", () => {
    expect(reportsPage).toContain("branch?: string };");
    expect(reportsPage).toContain("resolveBranchView(orgId, user, filters.branch)");
    expect(reportsPage).toContain("const branch = branchView.where;");
    const exportLinks = [...reportsPage.matchAll(/href: `(\/api\/reports\/export\?type=[^`]*)`/g)].map((m) => m[1]);
    expect(exportLinks.length).toBeGreaterThan(5);
    // Stock levels is a whole-business file (see the route); sales by person
    // follows the branch since the money helpers take one.
    const whole = ["type=inventory-stock"];
    for (const link of exportLinks) {
      const shared = whole.some((w) => link.includes(w));
      expect({ link, keeps: link.endsWith("${keepBranch}") }).toEqual({ link, keeps: !shared });
    }
  });

  test("every job, sale, payment, quotation, lead and target query on the reports page carries the branch", () => {
    const reads = [...reportsPage.matchAll(/prisma\s*\.(job|sale|payment|quotation|lead|salesTarget)\s*\.(?:findMany|findFirst|count|groupBy|aggregate)\(\{[\s\S]*?where: \{([^}]*)/g)];
    expect(reads.length).toBeGreaterThan(10);
    for (const [, model, where] of reads) {
      expect({ model, where, branch: where.includes("...branch") }).toEqual({ model, where, branch: true });
    }
  });
});
