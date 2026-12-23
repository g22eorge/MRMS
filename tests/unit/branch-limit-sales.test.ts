import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { branchWhere, canSeeBranch } from "@/lib/branches/scope";
import { leadScopeWhere } from "@/lib/leads/access";
import { prisma } from "@/lib/prisma";

// ADR-012 for sales, the till and leads: someone limited to a branch sees
// that branch's sales and leads only; an administrator, or staff with no
// branch, sees them all.

const stamp = Date.now();
const orgId = `org_brs_${stamp}`;
const northId = `br_north_${stamp}`;
const southId = `br_south_${stamp}`;
const limitedId = `u_lim_${stamp}`;

const admin = { id: `u_admin_${stamp}`, role: "ADMIN", branchId: northId };
const unplaced = { id: `u_free_${stamp}`, role: "OPS", branchId: null };
const limited = { id: limitedId, role: "OPS", branchId: northId };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Branch sales", slug: orgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.sale.createMany({
    data: [
      { id: `s_n_${stamp}`, orgId, branchId: northId, saleNumber: `T-BRS-N-${stamp}`, status: "OPEN" },
      { id: `s_s_${stamp}`, orgId, branchId: southId, saleNumber: `T-BRS-S-${stamp}`, status: "OPEN" },
    ],
  });
  await prisma.lead.createMany({
    data: [
      { id: `l_n_${stamp}`, orgId, branchId: northId, fullName: "North lead", phone: "0700000001" },
      { id: `l_s_${stamp}`, orgId, branchId: southId, fullName: "South lead", phone: "0700000002" },
    ],
  });
});

afterAll(async () => {
  await prisma.lead.deleteMany({ where: { orgId } });
  await prisma.sale.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

async function saleIds(user: { role: string; branchId?: string | null }) {
  // The till list's where: app/(app)/pos/page.tsx (orgDb adds orgId).
  const rows = await prisma.sale.findMany({ where: { orgId, ...branchWhere(user), status: "OPEN" }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

async function leadIds(user: { id: string; role: string; branchId?: string | null }, ownOnly = false) {
  const rows = await prisma.lead.findMany({ where: { orgId, ...leadScopeWhere(user, ownOnly) }, select: { id: true } });
  return rows.map((r) => r.id).sort();
}

describe("sales by branch", () => {
  test("a limited person sees their branch's sales only", async () => {
    expect(await saleIds(limited)).toEqual([`s_n_${stamp}`]);
  });

  test("an administrator and staff with no branch see both", async () => {
    const both = [`s_n_${stamp}`, `s_s_${stamp}`].sort();
    expect(await saleIds(admin)).toEqual(both);
    expect(await saleIds(unplaced)).toEqual(both);
  });

  test("a sale of another branch is not found by id", async () => {
    const other = await prisma.sale.findFirst({ where: { id: `s_s_${stamp}`, orgId, ...branchWhere(limited) } });
    expect(other).toBeNull();
    const south = await prisma.sale.findUniqueOrThrow({ where: { id: `s_s_${stamp}` }, select: { branchId: true } });
    expect(canSeeBranch(limited, south.branchId)).toBe(false);
    expect(canSeeBranch(admin, south.branchId)).toBe(true);
  });
});

describe("leads by branch", () => {
  test("a limited person sees their branch's leads only", async () => {
    expect(await leadIds(limited)).toEqual([`l_n_${stamp}`]);
  });

  test("an administrator and staff with no branch see both", async () => {
    const both = [`l_n_${stamp}`, `l_s_${stamp}`].sort();
    expect(await leadIds(admin)).toEqual(both);
    expect(await leadIds(unplaced)).toEqual(both);
  });

  test("the own-only limit and the branch limit both apply", async () => {
    // Neither lead is theirs: nothing, though one is on their branch.
    expect(await leadIds(limited, true)).toEqual([]);
    expect(leadScopeWhere(limited, true)).toEqual({
      branchId: northId,
      OR: [{ assignedToId: limitedId }, { createdById: limitedId }],
    });
    expect(leadScopeWhere(admin, false)).toEqual({});
  });
});

// Every file in the area that reads sales or leads must apply the branch
// limit, or be listed here with the reason it reads the whole business.
const AREA = [
  "app/(app)/sales",
  "app/(app)/pos",
  "app/(app)/targets",
  "app/api/sales",
  "lib/pos",
  "lib/leads",
  "lib/targets",
];

const WHOLE_BUSINESS: Record<string, string> = {
  // The scheduled leads job reminds every owner and marks stale leads across
  // the business; cron jobs are outside the limit.
  "lib/leads/daily.ts": "cron: runs for the whole business, no signed-in person",
  // Takes the branch as an argument: Reports passes the branch view it has
  // already limited, Targets the target's own branch or none.
  // Takes the branch and the people as arguments: the team page passes the
  // people the viewer may see, a dashboard the viewer alone.
  "lib/leads/person-progress.ts": "library: the caller passes the branch and people it may see",
  // Takes the branch as an argument, like person-progress: a branch target
  // counts its branch, any other target the whole business.
  // The till's actions (pos/[id]/page.tsx) check the sale with saleInReach or
  // branchWhere before they change its lines or totals.
  "lib/pos/sale-lines.ts": "library: the caller has checked the sale's branch",
  "lib/pos/sale-totals.ts": "library: the caller has checked the sale's branch",
  "app/(app)/pos/new-sale.ts": "only asks whether a sale number is taken, which is unique across branches",
  "lib/targets/counts.ts": "library: the caller passes the branch a target is for",
};

const CALL = /\.(sale|lead)\.(findMany|count|findFirst|aggregate)\(/;
const LIMIT = /branchWhere|canSeeBranch|leadScopeWhere|saleInReach/;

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

describe("source scan: sales, till and leads apply the branch limit", () => {
  const root = process.cwd();
  const files = AREA.flatMap((dir) => filesUnder(join(root, dir)));

  test("the area has files to scan", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  test("every file that reads sales or leads uses the branch limit or is listed", () => {
    const missing: string[] = [];
    for (const file of files) {
      const rel = relative(root, file);
      const text = readFileSync(file, "utf8");
      if (!CALL.test(text)) continue;
      if (rel in WHOLE_BUSINESS) continue;
      if (!LIMIT.test(text)) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });

  test("every listed file still exists and still reads sales or leads", () => {
    for (const rel of Object.keys(WHOLE_BUSINESS)) {
      const text = readFileSync(join(root, rel), "utf8");
      expect(CALL.test(text)).toBe(true);
    }
  });
});
