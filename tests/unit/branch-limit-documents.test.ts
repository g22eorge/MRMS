import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { recordOnUserBranch } from "@/app/(app)/documents/branch-access";
import { branchWhere } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

// ADR-012 for documents: someone limited to a branch sees and acts on that
// branch's invoices, payments and other documents only; an administrator, or
// staff with no branch, sees them all.

const stamp = Date.now();
const orgId = `org_brd_${stamp}`;
const northId = `br_dn_${stamp}`;
const southId = `br_ds_${stamp}`;
const invNorth = `inv_n_${stamp}`;
const invSouth = `inv_s_${stamp}`;
const payNorth = `pay_n_${stamp}`;
const paySouth = `pay_s_${stamp}`;

const admin = { role: "ADMIN", branchId: northId };
const unplaced = { role: "OPS", branchId: null };
const limited = { role: "OPS", branchId: northId };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Branch documents", slug: orgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.invoice.createMany({
    data: [
      { id: invNorth, orgId, branchId: northId, invoiceNumber: `T-BRD-N-${stamp}`, totalAmount: 100 },
      { id: invSouth, orgId, branchId: southId, invoiceNumber: `T-BRD-S-${stamp}`, totalAmount: 200 },
    ],
  });
  await prisma.payment.createMany({
    data: [
      { id: payNorth, orgId, branchId: northId, invoiceId: invNorth, amount: 50 },
      { id: paySouth, orgId, branchId: southId, invoiceId: invSouth, amount: 70 },
    ],
  });
});

afterAll(async () => {
  await prisma.payment.deleteMany({ where: { orgId } });
  await prisma.invoice.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

type Viewer = { role: string; branchId?: string | null };

async function invoiceIds(user: Viewer) {
  // The invoices list's where: app/(app)/documents/invoices/page.tsx.
  const rows = await prisma.invoice.findMany({ where: { orgId, ...branchWhere(user) }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

async function paymentIds(user: Viewer) {
  // The receipts list's where: app/(app)/documents/receipts/page.tsx.
  const rows = await prisma.payment.findMany({ where: { orgId, ...branchWhere(user) }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

describe("invoices and payments by branch", () => {
  test("a limited person sees their branch's invoices and payments only", async () => {
    expect(await invoiceIds(limited)).toEqual([invNorth]);
    expect(await paymentIds(limited)).toEqual([payNorth]);
  });

  test("an administrator and staff with no branch see both", async () => {
    expect(await invoiceIds(admin)).toEqual([invNorth, invSouth].sort());
    expect(await invoiceIds(unplaced)).toEqual([invNorth, invSouth].sort());
    expect(await paymentIds(admin)).toEqual([payNorth, paySouth].sort());
    expect(await paymentIds(unplaced)).toEqual([payNorth, paySouth].sort());
  });

  test("totals follow the limit", async () => {
    const sum = async (user: Viewer) =>
      (await prisma.payment.aggregate({ where: { orgId, ...branchWhere(user) }, _sum: { amount: true } }))._sum.amount;
    expect(Number(await sum(limited))).toBe(50);
    expect(Number(await sum(admin))).toBe(120);
  });

  test("an action refuses a record of another branch as not found", async () => {
    expect(await recordOnUserBranch(limited, orgId, "invoice", invSouth)).toBe(false);
    expect(await recordOnUserBranch(limited, orgId, "invoice", invNorth)).toBe(true);
    expect(await recordOnUserBranch(limited, orgId, "payment", paySouth)).toBe(false);
    expect(await recordOnUserBranch(admin, orgId, "invoice", invSouth)).toBe(true);
    expect(await recordOnUserBranch(unplaced, orgId, "payment", paySouth)).toBe(true);
    // Another business's id is never on the person's branch.
    expect(await recordOnUserBranch(limited, `${orgId}_other`, "invoice", invNorth)).toBe(false);
    expect(await recordOnUserBranch(limited, orgId, "invoice", "")).toBe(false);
  });
});

// Every page under app/(app)/documents and every staff document route that
// reads a branch-carrying document must apply the branch limit, or be listed
// here with the reason it reads the whole business.
const AREA = [
  "app/(app)/documents",
  "app/api/invoices",
  "app/api/quotations",
  "app/api/credit-notes",
  "app/api/delivery-notes",
  "app/api/refunds",
  "app/api/payments",
];

const WHOLE_BUSINESS: Record<string, string> = {
  // The helper itself: it is the limit.
  "app/(app)/documents/branch-access.ts": "the branch check used by the actions",
};

const CALL = /\b(invoice|quotation|payment|receipt|refund|creditNote|deliveryNote)\.(findMany|count|findFirst|findUnique|aggregate|groupBy|updateMany|deleteMany|delete|update)\(/;
const LIMIT = /branchWhere|canSeeBranch|recordOnUserBranch/;

// Files that read no document by id but hand an id to a shared helper.
const HANDS_OFF_ID = /render\w+Pdf\(|share\w+Document\(|sendOverdueInvoiceReminder\(|sendQuoteFollowUpFor\w+\(/;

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

describe("source scan: documents apply the branch limit", () => {
  const root = process.cwd();
  const files = AREA.flatMap((dir) => filesUnder(join(root, dir)));

  test("the area has files to scan", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  test("every file that reads a document, or passes an id on, uses the branch limit or is listed", () => {
    const missing: string[] = [];
    for (const file of files) {
      const rel = relative(root, file);
      const text = readFileSync(file, "utf8");
      if (!CALL.test(text) && !HANDS_OFF_ID.test(text)) continue;
      if (rel in WHOLE_BUSINESS) continue;
      if (!LIMIT.test(text)) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });

  test("every staff PDF route checks the branch", () => {
    const pdfRoutes = [
      "app/api/invoices/[id]/pdf/route.ts",
      "app/api/quotations/[id]/route.ts",
      "app/api/credit-notes/[id]/route.ts",
      "app/api/delivery-notes/[id]/route.ts",
      "app/api/refunds/[id]/route.ts",
      "app/api/payments/[id]/receipt/route.ts",
    ];
    for (const rel of pdfRoutes) {
      expect({ rel, limited: LIMIT.test(readFileSync(join(root, rel), "utf8")) }).toEqual({ rel, limited: true });
    }
  });

  test("every listed file still exists", () => {
    for (const rel of Object.keys(WHOLE_BUSINESS)) {
      expect(statSync(join(root, rel)).isFile()).toBe(true);
    }
  });
});
