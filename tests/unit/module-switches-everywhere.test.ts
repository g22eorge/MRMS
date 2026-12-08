/**
 * A switched-off module refuses its server actions, API routes and scheduled
 * jobs, as its pages already did (review finding 43, 2026-12-08).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { runOverdueChecksForOrg } from "@/lib/jobs/overdue-alerts";
import { assertModule } from "@/lib/module-access";
import { orgsWithModule } from "@/lib/module-where";
import { MODULE_OFF_MESSAGE, readOnlyMessage } from "@/lib/read-only-refusal";
import { HREF_MODULE } from "@/lib/nav/href-module";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
const tag = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(teardownTestDb);

test("a refusal carries words the error page can show", async () => {
  const err = await assertModule(null, "POS").then(() => null, (e: unknown) => e as Error & { digest?: string });
  expect(err?.digest).toBe("MODULE_OFF:POS");
  expect(readOnlyMessage(err?.digest)).toBe(MODULE_OFF_MESSAGE);
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

test("every server action in a module's area checks the module after signing in", () => {
  const areas = Object.keys(HREF_MODULE);
  const missing: string[] = [];
  for (const file of walk("app/(app)")) {
    const src = readFileSync(file, "utf8");
    if (!src.includes('"use server"')) continue;
    const route = "/" + relative("app/(app)", file).split("/").slice(0, -1).filter((s) => !s.startsWith("(")).join("/");
    if (!areas.some((a) => route === a || route.startsWith(`${a}/`))) continue;
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      if (!/await requireOrgSession\(\)/.test(line)) return;
      const next = lines.slice(i + 1, i + 8).join("\n");
      if (!next.includes("assertModule(")) missing.push(`${file}:${i + 1}`);
    });
  }
  expect(missing).toEqual([]);
});

test("the scheduled jobs pass over a business with the module off", async () => {
  const orgId = (await createOrg(db, `modules-off-${tag}`)).id;
  const admin = (await createUser(db, orgId, { role: "ADMIN" })).id;
  const branchId = await mainBranch(db, orgId);
  const job = await createTestJob(db, orgId, admin);
  if (!job) throw new Error("no job");
  await db.job.update({ where: { id: job.id }, data: { status: "IN_REPAIR", receivedAt: new Date(Date.now() - 20 * 86_400_000) } });
  await db.part.create({ data: { orgId, name: "Charger", sku: `SKU-${tag}`, qtyOnHand: 0, reorderLevel: 2 } as never });
  const supplier = await db.supplier.create({ data: { orgId, name: "Parts Co" } as never });
  await db.purchaseOrder.create({
    data: { orgId, branchId, supplierId: supplier.id, status: "ORDERED", reference: `PO-${tag}`, expectedAt: new Date(Date.now() - 3 * 86_400_000) } as never,
  });

  // Everything on: no grants at all is an organisation from before modules.
  await db.orgModuleGrant.deleteMany({ where: { orgId } });
  expect(await runOverdueChecksForOrg(orgId)).toMatchObject({ overdueJobs: 1, latePurchaseOrders: 1, lowStock: 1 });

  // Only inventory on.
  await db.orgModuleGrant.create({ data: { orgId, module: "INVENTORY" } as never });
  expect(await runOverdueChecksForOrg(orgId)).toMatchObject({ overdueJobs: 0, latePurchaseOrders: 0, lowStock: 1 });

  const withSales = await db.organization.count({ where: { id: orgId, ...orgsWithModule("SALES") } });
  const withInventory = await db.organization.count({ where: { id: orgId, ...orgsWithModule("INVENTORY") } });
  expect([withSales, withInventory]).toEqual([0, 1]);
});

test("the routes behind switched-off pages answer 403", () => {
  for (const [file, module] of [
    ["app/api/finance/statements/export/route.ts", "INVOICING"],
    ["app/api/payments/[id]/receipt/route.ts", "INVOICING"],
    ["app/api/meta/sale/[id]/route.ts", "POS"],
    ["app/api/meta/job/[id]/route.ts", "JOBS"],
    ["app/api/uploads/[...segments]/route.ts", "JOBS"],
  ]) {
    expect(readFileSync(file, "utf8")).toContain(`apiModuleDenied(orgId, OrgModule.${module})`);
  }
  expect(readFileSync("app/api/repair-requests/route.ts", "utf8")).toContain("has(OrgModule.JOBS)");
  expect(readFileSync("app/(app)/finance/layout.tsx", "utf8")).toContain("requireModule(OrgModule.INVOICING)");
});
