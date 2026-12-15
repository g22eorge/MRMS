import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { branchWhere, canSeeBranch } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

// ADR-012 for expenses, payables, stock and purchasing: someone limited to a
// branch sees that branch's expenses, supplier bills, orders, receipts,
// counts, transfers and locations only; an administrator, or staff with no
// branch, sees them all.

const stamp = Date.now();
const orgId = `org_brf_${stamp}`;
const northId = `br_fn_${stamp}`;
const southId = `br_fs_${stamp}`;
const userId = `u_brf_${stamp}`;
const supplierId = `sup_brf_${stamp}`;

const admin = { role: "ADMIN", branchId: northId };
const unplaced = { role: "OPS", branchId: null };
const limited = { role: "OPS", branchId: northId };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Branch finance", slug: orgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.user.create({ data: { id: userId, name: "Staff", email: `${orgId}@example.test`, orgId, role: "ADMIN" } });
  await prisma.supplier.create({ data: { id: supplierId, orgId, name: "Supplier" } });
  await prisma.expense.createMany({
    data: [
      { id: `e_n_${stamp}`, orgId, branchId: northId, expenseNumber: `T-BRF-EN-${stamp}`, description: "North rent", amount: 100, createdById: userId },
      { id: `e_s_${stamp}`, orgId, branchId: southId, expenseNumber: `T-BRF-ES-${stamp}`, description: "South rent", amount: 200, createdById: userId },
    ],
  });
  await prisma.supplierBill.createMany({
    data: [
      { id: `b_n_${stamp}`, orgId, branchId: northId, billNumber: `T-BRF-BN-${stamp}`, supplierId, subtotal: 50, totalAmount: 50, status: "POSTED", createdById: userId },
      { id: `b_s_${stamp}`, orgId, branchId: southId, billNumber: `T-BRF-BS-${stamp}`, supplierId, subtotal: 70, totalAmount: 70, status: "POSTED", createdById: userId },
    ],
  });
});

afterAll(async () => {
  await prisma.supplierBill.deleteMany({ where: { orgId } });
  await prisma.expense.deleteMany({ where: { orgId } });
  await prisma.supplier.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

type Viewer = { role: string; branchId?: string | null };

async function expenseIds(user: Viewer) {
  // The expenses list and the Payables tab: app/(app)/finance/expenses/page.tsx, app/(app)/payables/page.tsx.
  const rows = await prisma.expense.findMany({ where: { orgId, ...branchWhere(user), paidAt: null }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

async function billIds(user: Viewer) {
  // The supplier bills list and the Payables tab.
  const rows = await prisma.supplierBill.findMany({ where: { orgId, ...branchWhere(user), status: { in: ["POSTED", "PART_PAID"] } }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

describe("expenses and supplier bills by branch", () => {
  test("a limited person sees their branch's expenses and bills only", async () => {
    expect(await expenseIds(limited)).toEqual([`e_n_${stamp}`]);
    expect(await billIds(limited)).toEqual([`b_n_${stamp}`]);
  });

  test("an administrator and staff with no branch see both", async () => {
    expect(await expenseIds(admin)).toEqual([`e_n_${stamp}`, `e_s_${stamp}`].sort());
    expect(await expenseIds(unplaced)).toEqual([`e_n_${stamp}`, `e_s_${stamp}`].sort());
    expect(await billIds(admin)).toEqual([`b_n_${stamp}`, `b_s_${stamp}`].sort());
    expect(await billIds(unplaced)).toEqual([`b_n_${stamp}`, `b_s_${stamp}`].sort());
  });

  test("totals follow the same limit", async () => {
    const owed = async (user: Viewer) =>
      (await prisma.supplierBill.aggregate({ where: { orgId, ...branchWhere(user) }, _sum: { totalAmount: true } }))._sum.totalAmount;
    expect(await owed(limited)).toBe(50);
    expect(await owed(admin)).toBe(120);
  });

  test("a record of another branch is not found by id", async () => {
    expect(await prisma.expense.findFirst({ where: { id: `e_s_${stamp}`, orgId, ...branchWhere(limited) } })).toBeNull();
    expect(await prisma.supplierBill.findFirst({ where: { id: `b_s_${stamp}`, orgId, ...branchWhere(limited) } })).toBeNull();
    const south = await prisma.supplierBill.findUniqueOrThrow({ where: { id: `b_s_${stamp}` }, select: { branchId: true } });
    expect(canSeeBranch(limited, south.branchId)).toBe(false);
    expect(canSeeBranch(admin, south.branchId)).toBe(true);
    expect(canSeeBranch(unplaced, south.branchId)).toBe(true);
  });
});

// Every file in the area that reads one of these records must apply the
// branch limit, or be listed here with the reason it does not.
const AREA = [
  "app/(app)/finance/expenses",
  "app/(app)/payables",
  "app/(app)/payout-followups",
  "app/(app)/inventory",
  "app/api/procurement/documents",
  "lib/inventory",
];

const NOT_LIMITED_HERE: Record<string, string> = {
  "lib/inventory/locations.ts": "helper with no signed-in person: the business's default location; callers check the branch",
  "lib/inventory/stock.ts": "helper with no signed-in person: moves stock at a location the caller has already checked",
  "lib/inventory/job-parts.ts": "parts used on a job; the job's own branch check belongs to the jobs area",
  "lib/inventory/stock-count.ts": "takes the caller's branch condition as `branch` (stock-counts/actions.ts passes branchWhere)",
  "lib/inventory/purchase-details.ts": "helper with no signed-in person: the order is checked with branchWhere by addPurchaseDetailsAction (purchase-orders/actions.ts)",
  "lib/inventory/transfer-return.ts": "takes the caller's branch condition as `branch` (transfers/actions.ts passes branchWhere)",
};

const CALL = /\.(expense|expensePayment|supplierBill|supplierPayment|purchaseOrder|purchaseRequest|goodsReceived|stockCount|stockTransfer|stockLocation)\.(findMany|findFirst|findUnique|count|aggregate|groupBy|updateMany|update|deleteMany|delete)\(/;
// resolveBranchView (lib/reports/branch-view.ts) applies branchWhere for a list
// that also takes a picked branch (?branch=), so it counts as the limit.
const LIMIT = /branchWhere|canSeeBranch|transferVisibleWhere|resolveBranchView/;

function filesUnder(dir: string): string[] {
  let out: string[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out = out.concat(filesUnder(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

describe("source scan: expenses, payables, stock and purchasing apply the branch limit", () => {
  const root = process.cwd();
  const files = AREA.flatMap((dir) => filesUnder(join(root, dir)));

  test("the area has files to scan", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  test("every file that reads these records uses the branch limit or is listed", () => {
    const missing: string[] = [];
    for (const file of files) {
      const rel = relative(root, file);
      const text = readFileSync(file, "utf8");
      if (!CALL.test(text)) continue;
      if (rel in NOT_LIMITED_HERE) continue;
      if (!LIMIT.test(text)) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });

  test("every listed file still exists and still reads these records", () => {
    for (const rel of Object.keys(NOT_LIMITED_HERE)) {
      const text = readFileSync(join(root, rel), "utf8");
      expect(CALL.test(text)).toBe(true);
    }
  });

  test("the two helpers that take a branch condition still apply it", () => {
    for (const rel of ["lib/inventory/stock-count.ts", "lib/inventory/transfer-return.ts"]) {
      expect(readFileSync(join(root, rel), "utf8")).toContain("...(input.branch ?? {})");
    }
  });
});
