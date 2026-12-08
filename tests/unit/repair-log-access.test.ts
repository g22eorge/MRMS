/**
 * The repair log (work done, parts replaced) is the technician's record of
 * the job. Whoever repairs or runs the workshop writes it; the front desk and
 * finance read it. The rule lives in can.editRepairLog and is enforced by
 * updateJobAction, driven here the way the job page's form drives it.
 */
import { beforeAll, expect, mock, test } from "bun:test";
import { mainBranch } from "./helpers";

process.env.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET ?? "test-secret";

const ORG_ID = "org_eis_01";
const USER_ID = "cmtegkmuc00012lxeb69ll102";

mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));
mock.module("@/lib/deployment-context", () => ({
  getDeploymentContext: async () => ({ mode: "COMMERCIAL_MULTI_TENANT", fixedOrgId: null }),
}));
mock.module("@/lib/platform-admin", () => ({ checkIsPlatformAdmin: () => false }));

let asRole = "ADMIN";
let extra: string[] = [];
mock.module("@/lib/session", () => ({
  getCurrentUserRole: async () => {
    const user = { id: USER_ID, email: "admin@eagle.test", name: "Test User", role: asRole, orgId: ORG_ID, permissions: extra, accessMode: "FULL" };
    return { session: { id: "sess-test", userId: user.id, user, expiresAt: new Date(Date.now() + 3_600_000) }, user };
  },
  getCurrentUserRoleOptional: async () => ({ session: null, user: null }),
}));

const { updateJobAction } = await import("../../app/(app)/jobs/[id]/actions");
const { can, asPermissionUser } = await import("@/lib/permissions");
const { prisma } = await import("@/lib/prisma");

let clientId = "";
beforeAll(async () => {
  await prisma.organization.upsert({ where: { id: ORG_ID }, update: {}, create: { id: ORG_ID, name: "EIS Test Org", slug: "org-eis-01-test" } });
  await prisma.user.upsert({
    where: { id: USER_ID },
    update: { orgId: ORG_ID, isActive: true },
    create: { id: USER_ID, name: "E2E Admin", email: "admin@eagle.test", orgId: ORG_ID, role: "ADMIN" },
  });
  clientId = (await prisma.client.create({
    data: { fullName: "Repair Log Client", phone: `+256701${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`, orgId: ORG_ID },
  })).id;
});

async function saveRepairLog(role: string, permissions: string[] = []) {
  const job = await prisma.job.create({
    data: {
      jobNumber: `TEST-RLOG-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, orgId: ORG_ID, branchId: await mainBranch(prisma, ORG_ID), clientId, createdById: USER_ID,
      brand: "Samsung", model: "Galaxy S23", deviceType: "PHONE_ANDROID", issueDescription: "Screen", status: "IN_REPAIR",
      workDone: "as the technician wrote it",
    },
    select: { id: true, updatedAt: true },
  });
  asRole = role;
  extra = permissions;
  const fd = new FormData();
  fd.set("jobId", job.id);
  fd.set("expectedUpdatedAt", job.updatedAt.toISOString());
  fd.set("workDone", "changed");
  fd.set("partsReplaced", "changed");
  const res = await updateJobAction(fd);
  const after = await prisma.job.findUnique({ where: { id: job.id }, select: { workDone: true, partsReplaced: true } });
  return { error: res.error ?? null, ...after };
}

test("whoever repairs or runs the workshop may write the repair log; the counter and the office may not", () => {
  const allowed = (role: string, permissions: string[] = []) => can.editRepairLog(asPermissionUser(role as never, permissions));
  for (const role of ["ADMIN", "MANAGER", "OPS", "OPERATIONS_MANAGER", "TECH_MANAGER", "TECHNICIAN_INTERNAL", "TECH_FIELD", "TECHNICIAN_EXTERNAL"]) {
    expect([role, allowed(role)]).toEqual([role, true]);
  }
  for (const role of ["FRONT_DESK", "FINANCE", "SALES", "SALES_MANAGER"]) {
    expect([role, allowed(role)]).toEqual([role, false]);
  }
  expect(allowed("FRONT_DESK", ["can_run_internal_repairs"])).toBe(true);
  expect(allowed("FRONT_DESK", ["can_assign_jobs"])).toBe(true);
});

test("the front desk cannot change the repair log, and what the technician wrote stays", async () => {
  const result = await saveRepairLog("FRONT_DESK");
  expect(result.error).toContain("repair log");
  expect(result.workDone).toBe("as the technician wrote it");
  expect(result.partsReplaced).toBeNull();
});

test("operations can still write it", async () => {
  const result = await saveRepairLog("OPS");
  expect(result.error).toBeNull();
  expect(result.workDone).toBe("changed");
  expect(result.partsReplaced).toBe("changed");
});

test("a front desk user given repair rights can write it", async () => {
  const result = await saveRepairLog("FRONT_DESK", ["can_run_internal_repairs"]);
  expect(result.error).toBeNull();
  expect(result.workDone).toBe("changed");
});
