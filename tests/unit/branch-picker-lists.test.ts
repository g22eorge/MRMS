/**
 * The branch picker on the everyday lists (ADR-012).
 *
 * Someone who sees every branch may narrow Sales, Expenses, Payables,
 * Complaints, Warranty, Intake, Field visits and the stock and purchasing
 * lists to one branch with ?branch=<id>, as on the Jobs list. A picked branch
 * is a view filter only: someone limited to a branch keeps their own, and the
 * actions on those pages keep `branchWhere(user)`.
 *
 * Behaviour runs on the scratch database; the pages build their queries
 * inline, so they are checked as source.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { withBranchParam } from "@/lib/branches/keep-branch";
import { serviceFeedbackSummary } from "@/lib/feedback/summary";
import { transferVisibleWhere } from "@/lib/inventory/transfer-access";
import { bulkPayBranch, bulkPayTargets } from "@/lib/payables/bulk-pay";
import { warrantyCostSummary } from "@/lib/warranty/cost";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgId = `org_bpl_${stamp}`;
const otherOrgId = `org_bpl_other_${stamp}`;
const mainId = `br_bpl_main_${stamp}`;
const cityId = `br_bpl_city_${stamp}`;
const theirsId = `br_bpl_theirs_${stamp}`;
const userId = `u_bpl_${stamp}`;
const mainShelf = `loc_bpl_main_${stamp}`;
const mainBack = `loc_bpl_back_${stamp}`;
const cityShelf = `loc_bpl_city_${stamp}`;

const admin = { role: "ADMIN", branchId: null };
const limitedCity = { role: "OPS", branchId: cityId };

beforeAll(async () => {
  for (const id of [orgId, otherOrgId]) {
    await prisma.organization.create({ data: { id, name: `Picker ${id}`, slug: id } });
  }
  await prisma.branch.create({ data: { id: mainId, orgId, name: "Main", isDefault: true } });
  await prisma.branch.create({ data: { id: cityId, orgId, name: "City" } });
  await prisma.branch.create({ data: { id: theirsId, orgId: otherOrgId, name: "Theirs", isDefault: true } });
  await prisma.user.create({ data: { id: userId, orgId, name: "Picker test", email: `bpl_${stamp}@example.test` } });
  await prisma.stockLocation.create({ data: { id: mainShelf, orgId, name: "Main shelf", branchId: mainId } });
  await prisma.stockLocation.create({ data: { id: mainBack, orgId, name: "Main back room", branchId: mainId } });
  await prisma.stockLocation.create({ data: { id: cityShelf, orgId, name: "City shelf", branchId: cityId } });

  const transfer = (n: string, branchId: string, from: string, to: string) =>
    prisma.stockTransfer.create({
      data: { id: `st_bpl_${n}_${stamp}`, orgId, branchId, transferNumber: `ST-BPL-${n}-${stamp}`, fromLocationId: from, toLocationId: to, createdById: userId },
    });
  await transfer("main_to_city", mainId, mainShelf, cityShelf);
  await transfer("city_to_main", cityId, cityShelf, mainShelf);
  await transfer("main_inside", mainId, mainShelf, mainBack);

  const complaint = (n: string, branchId: string) =>
    prisma.complaint.create({
      data: { orgId, branchId, complaintNumber: `CMP-BPL-${n}-${stamp}`, clientName: "Client", clientPhone: "0700000000", description: "Test" },
    });
  await complaint("main", mainId);
  await complaint("city", cityId);
  // Resolved complaints, one each, for the feedback figures.
  const resolvedAt = new Date();
  for (const [n, branchId] of [["res_main", mainId], ["res_city", cityId]] as const) {
    await prisma.complaint.create({
      data: { orgId, branchId, complaintNumber: `CMP-BPL-${n}-${stamp}`, clientName: "Client", clientPhone: "0700000000", description: "Test", status: "RESOLVED", resolvedAt, ratedAt: resolvedAt, satisfactionRating: 1 },
    });
  }

  // Unpaid expenses on each branch, recorded today: the "Not late yet" group.
  for (const [n, branchId] of [["main", mainId], ["city", cityId]] as const) {
    await prisma.expense.create({
      data: { id: `ex_bpl_${n}_${stamp}`, orgId, branchId, expenseNumber: `EXP-BPL-${n}-${stamp}`, description: "Test", amount: 100, createdById: userId },
    });
  }

  // A job on each branch, rated and honoured under warranty.
  const client = await prisma.client.create({ data: { id: `cl_bpl_${stamp}`, orgId, fullName: "Client", phone: `07${String(stamp).slice(-8)}` } });
  const fees = { main: 100, city: 40 } as const;
  for (const [n, branchId] of [["main", mainId], ["city", cityId]] as const) {
    const job = await prisma.job.create({
      data: {
        id: `job_bpl_${n}_${stamp}`, orgId, branchId, jobNumber: `BPL-${n}-${stamp}`, clientId: client.id, deviceType: "TABLET",
        brand: "B", model: "M", issueDescription: "x", createdById: userId, externalTechFee: fees[n],
      },
    });
    await prisma.jobFeedback.create({ data: { orgId, jobId: job.id, rating: n === "main" ? 5 : 1 } });
    await prisma.warrantyClaim.create({
      data: { orgId, branchId, originalJobId: job.id, warrantyJobId: job.id, reason: "Test", status: "RESOLVED", closedAt: new Date() },
    });
  }
});

afterAll(async () => {
  await prisma.warrantyClaim.deleteMany({ where: { orgId } });
  await prisma.jobFeedback.deleteMany({ where: { orgId } });
  await prisma.job.deleteMany({ where: { orgId } });
  await prisma.client.deleteMany({ where: { orgId } });
  await prisma.expense.deleteMany({ where: { orgId } });
  await prisma.complaint.deleteMany({ where: { orgId } });
  await prisma.stockTransfer.deleteMany({ where: { orgId } });
  await prisma.stockLocation.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.branch.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

async function transfersSeen(user: { role: string; branchId: string | null }, rawPicked?: string | null): Promise<string[]> {
  const view = await resolveBranchView(orgId, user, rawPicked);
  const where = await transferVisibleWhere(prisma, orgId, user, view.picked);
  const rows = await prisma.stockTransfer.findMany({ where: { orgId, AND: [where] }, select: { id: true } });
  return rows.map((r) => r.id.replace(`st_bpl_`, "").replace(`_${stamp}`, "")).sort();
}

describe("the transfers list with a picked branch", () => {
  test("a picked branch shows what it sends and what comes to it", async () => {
    expect(await transfersSeen(admin, cityId)).toEqual(["city_to_main", "main_to_city"]);
    expect(await transfersSeen(admin, mainId)).toEqual(["city_to_main", "main_inside", "main_to_city"]);
  });

  test("no branch picked shows every transfer", async () => {
    expect(await transfersSeen(admin)).toEqual(["city_to_main", "main_inside", "main_to_city"]);
    expect(await transferVisibleWhere(prisma, orgId, admin, null)).toEqual({});
  });

  test("a limited person's picked branch is ignored: they see their own", async () => {
    expect(await transfersSeen(limitedCity, mainId)).toEqual(["city_to_main", "main_to_city"]);
    expect(await transferVisibleWhere(prisma, orgId, limitedCity, mainId)).toEqual(
      await transferVisibleWhere(prisma, orgId, limitedCity),
    );
  });

  test("a branch of another business picked by hand matches nothing of this one", async () => {
    // resolveBranchView drops it, so the list covers every branch.
    expect(await transfersSeen(admin, theirsId)).toEqual(["city_to_main", "main_inside", "main_to_city"]);
    // Passed straight in, it has no locations here and owns no transfer here.
    const where = await transferVisibleWhere(prisma, orgId, admin, theirsId);
    expect(await prisma.stockTransfer.count({ where: { orgId, AND: [where] } })).toBe(0);
  });
});

describe("a list on a picked branch (complaints as the example)", () => {
  const seen = async (user: { role: string; branchId: string | null }, rawPicked?: string | null) => {
    const view = await resolveBranchView(orgId, user, rawPicked);
    const rows = await prisma.complaint.findMany({ where: { orgId, ...view.where }, select: { branchId: true } });
    return [...new Set(rows.map((r) => r.branchId))].sort();
  };

  test("someone who sees every branch can narrow it to one, or see all", async () => {
    expect(await seen(admin, cityId)).toEqual([cityId]);
    expect(await seen(admin)).toEqual([mainId, cityId].sort());
  });

  test("someone limited to a branch sees their own whatever is picked", async () => {
    expect(await seen(limitedCity, mainId)).toEqual([cityId]);
  });
});

describe("paying a whole age group on Payables", () => {
  const paidIds = async (user: { role: string; branchId: string | null }, rawPicked: string | null) => {
    const branch = await bulkPayBranch(orgId, user, rawPicked);
    const rows = await bulkPayTargets(orgId, branch, "current");
    return rows.filter((r) => r.kind === "EXPENSE").map((r) => r.id).sort();
  };

  test("an administrator with a branch picked pays only that branch's rows", async () => {
    expect(await paidIds(admin, cityId)).toEqual([`ex_bpl_city_${stamp}`]);
    expect(await paidIds(admin, mainId)).toEqual([`ex_bpl_main_${stamp}`]);
  });

  test("with no branch picked, or one of another business, every branch is paid", async () => {
    const all = [`ex_bpl_city_${stamp}`, `ex_bpl_main_${stamp}`].sort();
    expect(await paidIds(admin, null)).toEqual(all);
    expect(await paidIds(admin, theirsId)).toEqual(all);
  });

  test("a limited person's picked branch is ignored: their own is paid", async () => {
    expect(await paidIds(limitedCity, mainId)).toEqual([`ex_bpl_city_${stamp}`]);
  });
});

describe("the feedback and warranty figures follow the branch", () => {
  test("service feedback: complaints by their branch, ratings by the rated job's branch", async () => {
    const all = await serviceFeedbackSummary(orgId);
    expect(all.ratings).toBe(2);
    expect(all.resolved).toBe(2);
    expect(all.reopened).toBe(2);

    const city = await serviceFeedbackSummary(orgId, 90, cityId);
    expect(city.ratings).toBe(1);
    expect(city.average).toBe(1);
    expect(city.low).toBe(1);
    expect(city.resolved).toBe(1);
    expect(city.reopened).toBe(1);

    const main = await serviceFeedbackSummary(orgId, 90, mainId);
    expect(main.average).toBe(5);
    expect(main.low).toBe(0);
  });

  test("warranty cost: only the branch's claims", async () => {
    expect((await warrantyCostSummary(orgId, "all")).externalCost).toBe(140);
    const city = await warrantyCostSummary(orgId, "all", undefined, cityId);
    expect(city.claimsHonoured).toBe(1);
    expect(city.externalCost).toBe(40);
    expect((await warrantyCostSummary(orgId, "all", undefined, mainId)).externalCost).toBe(100);
  });

  test("the pages pass the branch the list shows", () => {
    expect(readFileSync("app/(app)/complaints/page.tsx", "utf8")).toMatch(/serviceFeedbackSummary\(orgId, undefined, branchView\.where\.branchId\)/);
    expect(readFileSync("app/(app)/warranty/page.tsx", "utf8")).toMatch(/warrantyCostSummary\(orgId, costPeriod, undefined, branchView\.where\.branchId\)/);
  });
});

describe("going back to a list after an action keeps the branch", () => {
  const form = (branch?: string) => {
    const f = new FormData();
    if (branch !== undefined) f.set("branch", branch);
    return f;
  };

  test("the branch sent with the form is added to the address", () => {
    expect(withBranchParam("/complaints", form(cityId))).toBe(`/complaints?branch=${cityId}`);
    expect(withBranchParam("/payables?section=bills", form(cityId))).toBe(`/payables?section=bills&branch=${cityId}`);
  });

  test("no branch, or one that is not an id, leaves the address alone", () => {
    expect(withBranchParam("/complaints", form())).toBe("/complaints");
    expect(withBranchParam("/complaints", form("x&admin=1"))).toBe("/complaints");
  });

  const REDIRECTS: Array<[string, RegExp]> = [
    ["app/(app)/complaints/page.tsx", /redirect\(withBranchParam\("\/complaints", formData\)\)/],
    ["app/(app)/sales/page.tsx", /redirect\(withBranchParam\(`\/sales\?tab=leads&saved=/],
    ["app/(app)/finance/expenses/page.tsx", /redirect\(withBranchParam\("\/finance\/expenses", formData\)\)/],
    ["app/(app)/payout-followups/actions.ts", /withBranchParam\(`\/payables\?section=\$\{section\}`, formData\)/],
    ["app/(app)/inventory/transfers/actions.ts", /withBranchParam\("\/inventory\/transfers\?error=Receive/],
    ["app/(app)/inventory/purchase-requests/actions.ts", /withBranchParam\("\/inventory\/purchase-requests", formData\)/],
    ["app/(app)/inventory/supplier-bills/actions.ts", /withBranchParam\(`\/inventory\/supplier-bills\?error=/],
  ];
  for (const [file, pattern] of REDIRECTS) {
    test(`${file} sends the person back with the branch`, () => {
      expect(readFileSync(file, "utf8")).toMatch(pattern);
    });
  }
});

// ── The pages, as written ────────────────────────────────────────────────

type PageCheck = {
  /** What the page is called in a failure message. */
  path: string;
  /** The URL the page answers. */
  url: string;
  /** Export links on the page that must carry the branch. */
  exports?: RegExp[];
  /** An action, guard or record lookup in the page that must keep the person's own limit. */
  keepsOwnLimit?: RegExp[];
};

const PAGES: PageCheck[] = [
  {
    path: "app/(app)/sales/page.tsx",
    url: "/sales",
    exports: [/\/api\/reports\/export\?type=leads\$\{branchQuery\(branchView\)\}/],
  },
  {
    path: "app/(app)/finance/expenses/page.tsx",
    url: "/finance/expenses",
    exports: [/type=expenses&month=\$\{exportPeriod\.month\}\$\{branchQuery\(branchView\)\}/],
    keepsOwnLimit: [/tx\.expense\.updateMany\(\{ where: \{ id: expenseId, orgId, \.\.\.branchWhere\(user\), \.\.\.expenseScope\(user\) \}/, /where: \{ id: editId, orgId: user\.orgId \?\? "", \.\.\.branchWhere\(user\), \.\.\.expenseScope\(user\), AND: \{ NOT: MADE_BY_SALARIES \} \}/],
  },
  {
    path: "app/(app)/payables/page.tsx",
    url: "/payables",
    exports: [/if \(branchView\.picked\) p\.set\("branch", branchView\.picked\);\s*return `\/api\/payout-followups\/export/],
  },
  {
    path: "app/(app)/complaints/page.tsx",
    url: "/complaints",
    keepsOwnLimit: [/prisma\.complaint\.updateMany\(\{\s*where: \{ id, orgId, \.\.\.branchWhere\(user\) \}/, /where: \{ id: editId, orgId, \.\.\.branchWhere\(user\) \}/],
  },
  { path: "app/(app)/warranty/page.tsx", url: "/warranty" },
  { path: "app/(app)/intake/page.tsx", url: "/intake" },
  { path: "app/(app)/field/page.tsx", url: "/field" },
  {
    path: "app/(app)/inventory/purchase-requests/page.tsx",
    url: "/inventory/purchase-requests",
    exports: [/type: "purchase-requests",[^`]*branch: branchView\.picked/],
  },
  {
    path: "app/(app)/inventory/purchase-orders/page.tsx",
    url: "/inventory/purchase-orders",
    exports: [/type: "purchase-orders",[^`]*branch: branchView\.picked/],
  },
  {
    path: "app/(app)/inventory/goods-received/page.tsx",
    url: "/inventory/goods-received",
    exports: [/type: "goods-received",[^`]*branch: branchView\.picked/],
  },
  {
    path: "app/(app)/inventory/supplier-bills/page.tsx",
    url: "/inventory/supplier-bills",
    exports: [/type: "supplier-bills",[^`]*branch: branchView\.picked/],
  },
  { path: "app/(app)/inventory/transfers/page.tsx", url: "/inventory/transfers" },
  { path: "app/(app)/inventory/stock-counts/page.tsx", url: "/inventory/stock-counts" },
];

describe("each list page takes ?branch=", () => {
  for (const page of PAGES) {
    const source = readFileSync(page.path, "utf8");

    test(`${page.url}: resolves the branch view and shows the picker only when it should`, () => {
      expect(source).toMatch(/await resolveBranchView\(/);
      expect(source).toMatch(/\{branchView\.showPicker \? \(/);
      expect(source).toMatch(/<BranchPicker options=\{branchView\.options\} value=\{branchView\.picked\} className="max-sm:flex-1" \/>/);
    });

    test(`${page.url}: the list query follows the view, not the person's own limit`, () => {
      // No list query on the page body reads branchWhere(user) any more; what
      // is left is in server actions and record lookups (checked below).
      if (page.path.endsWith("transfers/page.tsx")) {
        expect(source).toMatch(/transferVisibleWhere\(prisma, orgId, user, branchView\.picked\)/);
      } else {
        expect(source).toMatch(/branchView\.where/);
      }
    });

    test(`${page.url}: filter links and forms keep the branch`, () => {
      if (page.path.endsWith("intake/page.tsx")) {
        // No filter links of its own; keyed so a new branch remounts the client list.
        expect(source).toMatch(/key=\{`\$\{branchView\.picked \?\? "all"\}:/);
        return;
      }
      const carries =
        (source.match(/branchView\.picked/g) ?? []).length + (source.match(/branchQuery\(branchView/g) ?? []).length;
      expect(carries).toBeGreaterThanOrEqual(3);
    });

    for (const pattern of page.exports ?? []) {
      test(`${page.url}: its Export link carries the branch`, () => {
        expect(source).toMatch(pattern);
      });
    }

    for (const pattern of page.keepsOwnLimit ?? []) {
      test(`${page.url}: actions and record lookups keep the person's own limit (${pattern.source.slice(0, 40)}...)`, () => {
        expect(source).toMatch(pattern);
      });
    }
  }
});

describe("the actions behind those lists keep the person's own limit", () => {
  const ACTIONS: Array<[string, RegExp]> = [
    ["app/(app)/sales/actions.ts", /branchWhere\(|leadScopeWhere\(|canSeeBranch\(/],
    ["app/(app)/payout-followups/actions.ts", /ownBill = await prisma\.supplierBill\.findFirst\(\{ where: \{ id: billId, orgId, \.\.\.branchWhere\(user\) \}/],
    ["app/(app)/inventory/transfers/actions.ts", /transferVisibleWhere\(tx, orgId, user\) : branchWhere\(user\)/],
    ["app/(app)/inventory/purchase-orders/actions.ts", /branchWhere\(|canSeeBranch\(/],
    ["app/(app)/inventory/purchase-requests/actions.ts", /branchWhere\(|canSeeBranch\(/],
    ["app/(app)/inventory/supplier-bills/actions.ts", /branchWhere\(|canSeeBranch\(/],
    ["app/(app)/inventory/stock-counts/actions.ts", /branchWhere\(|canSeeBranch\(/],
  ];
  for (const [file, pattern] of ACTIONS) {
    test(`${file} still limits by the signed-in person`, () => {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(pattern);
      expect(source).not.toMatch(/resolveBranchView\(/);
    });
  }

  test("the transfers action passes no picked branch to transferVisibleWhere", () => {
    const source = readFileSync("app/(app)/inventory/transfers/actions.ts", "utf8");
    expect(source).not.toMatch(/transferVisibleWhere\([^)]*,[^)]*,[^)]*,[^)]*\)/);
  });

  test("Payables sends the picked branch with \"Pay all\", and the action pays on that branch", () => {
    const page = readFileSync("app/(app)/payables/page.tsx", "utf8");
    expect(page).not.toMatch(/!branchView\.picked/);
    const form = page.slice(page.indexOf("<form action={payBucketAction}"));
    expect(form.slice(0, 400)).toMatch(/name="branch" value=\{branchView\.picked\}/);
    const action = readFileSync("app/(app)/payout-followups/actions.ts", "utf8");
    expect(action).toMatch(/bulkPayBranch\(orgId, user, String\(formData\.get\("branch"\)/);
    expect(action).toMatch(/bulkPayTargets\(orgId, branch, bucket, undefined, expenseScope\(user\)\)/);
  });
});
