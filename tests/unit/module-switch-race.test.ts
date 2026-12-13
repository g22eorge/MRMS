import { afterAll, expect, mock, test } from "bun:test";

import { prisma } from "@/lib/prisma";

const orgId = `org_modrace_${Date.now()}`;
// What the page was opened with; the plan may have changed since.
let sessionPlan = "STARTER";
mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({
    orgId,
    user: { id: "u", role: "ADMIN", accessMode: "FULL" },
    org: { plan: sessionPlan, access: { isSuspended: false, reason: null } },
  }),
}));
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));

const { setOrgModuleAction } = await import("@/app/(app)/settings/billing/module-actions");
const change = (module: string, enable: boolean) => {
  const form = new FormData();
  form.set("module", module);
  form.set("enable", String(enable));
  return setOrgModuleAction(form);
};
const modules = async () => (await prisma.orgModuleGrant.findMany({ where: { orgId } })).map((g) => g.module as string).sort();

afterAll(async () => {
  await prisma.orgModuleGrant.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

test("two switch-offs at once leave one module, never an empty list that reads as all of them", async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Race", slug: orgId, plan: "STARTER" } });
  for (let i = 0; i < 5; i += 1) {
    await prisma.orgModuleGrant.createMany({ data: (["JOBS", "REPORTS"] as const).map((module) => ({ orgId, module })), skipDuplicates: true });
    await Promise.all([change("JOBS", false), change("REPORTS", false)]);
    expect((await modules()).length).toBe(1);
  }
});

test("a page opened before the move to the free plan cannot switch a paid module on", async () => {
  sessionPlan = "GROWTH";
  expect((await change("POS", true)).ok).toBe(false);
  expect(await modules()).not.toContain("POS");
});
