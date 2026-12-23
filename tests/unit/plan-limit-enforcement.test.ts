import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkPlanLimit, planIncludes } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const starter = `org_lim_s_${stamp}`;
const enterprise = `org_lim_e_${stamp}`;

beforeAll(async () => {
  await prisma.organization.createMany({
    data: [
      { id: starter, name: "Starter Org", slug: starter, plan: "STARTER" },
      { id: enterprise, name: "Enterprise Org", slug: enterprise, plan: "ENTERPRISE" },
    ],
  });
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [starter, enterprise] } } });
  await prisma.$disconnect();
});

describe("checkPlanLimit", () => {
  test("allows up to the plan's number and refuses the next", async () => {
    expect((await checkPlanLimit(starter, "branches")).allowed).toBe(true);
    await prisma.branch.create({ data: { orgId: starter, name: "Main" } });
    const second = await checkPlanLimit(starter, "branches");
    expect(second.allowed).toBe(false);
    if (!second.allowed) expect(second.reason).toContain("1 branches");
  });

  test("counts suppliers that are active", async () => {
    await prisma.supplier.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({ orgId: starter, name: `S${i}`, isActive: i > 0 })),
    });
    expect((await checkPlanLimit(starter, "suppliers")).allowed).toBe(true);
    await prisma.supplier.create({ data: { orgId: starter, name: "S5" } });
    expect((await checkPlanLimit(starter, "suppliers")).allowed).toBe(false);
  });

  test("an unlimited plan is never refused", async () => {
    await prisma.branch.createMany({ data: [{ orgId: enterprise, name: "A" }, { orgId: enterprise, name: "B" }] });
    expect((await checkPlanLimit(enterprise, "branches")).allowed).toBe(true);
    expect(await planIncludes(enterprise, "customBranding")).toBe(true);
    expect(await planIncludes(starter, "inviteLinks")).toBe(false);
  });
});

describe("every advertised limit has a reader", () => {
  const read = (p: string) => readFileSync(join(import.meta.dir, "..", "..", p), "utf8");
  const sites: Array<[string, string]> = [
    ["app/(app)/settings/branches/actions.ts", '"branches"'],
    ["app/(app)/inventory/suppliers/actions.ts", '"suppliers"'],
    ["app/(app)/inventory/purchase-orders/actions.ts", '"purchaseOrdersPerMonth"'],
    ["app/(app)/inventory/purchase-requests/actions.ts", '"purchaseOrdersPerMonth"'],
    ["app/(app)/pos/new-sale.ts", '"salesPerMonth"'],
    ["lib/repairs/request.ts", '"repairRequestsPerMonth"'],
    ["app/(app)/settings/users/page.tsx", '"inviteLinks"'],
    ["app/(app)/settings/branding/page.tsx", '"customBranding"'],
  ];
  for (const [file, kind] of sites) {
    test(`${file} checks ${kind}`, () => {
      expect(read(file)).toContain(kind);
    });
  }
});
