import { beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { mainBranch } from "./helpers";

/**
 * Issue #9: every job status change goes through lib/jobs/transition.ts and
 * gets the same effects: its fields, the client's status message and the
 * status history row. The one-time external assignment form used to write the
 * status straight onto the job with none of them, and with no rules.
 *
 * Drives the real server actions with the session mocked, against the scratch
 * database.
 */

process.env.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET ?? "test-secret";

const ORG_ID = "org_job_transition_test";
const ADMIN = {
  id: "job-transition-test-admin",
  email: "job-transition-admin@example.invalid",
  name: "Transition Admin",
  role: "ADMIN" as const,
  orgId: ORG_ID,
  permissions: [] as string[],
  accessMode: "FULL" as const,
};

mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));
mock.module("@/lib/deployment-context", () => ({
  getDeploymentContext: async () => ({ mode: "COMMERCIAL_MULTI_TENANT", fixedOrgId: null }),
}));
mock.module("@/lib/platform-admin", () => ({ checkIsPlatformAdmin: () => false }));
mock.module("@/lib/session", () => ({
  getCurrentUserRole: async () => ({
    session: { id: "sess-transition", userId: ADMIN.id, user: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) },
    user: ADMIN,
  }),
  getCurrentUserRoleOptional: async () => ({ session: null, user: null }),
}));
// Client messages are recorded, not sent.
const sent: Array<{ to: string; jobId?: string; body: string }> = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  closeReplacedMessages: async () => {},
  sendMessage: async (input: { to: string; jobId?: string; body: string }) => {
    sent.push({ to: input.to, jobId: input.jobId, body: input.body });
    return { outboxId: "ob_test", status: "SENT" };
  },
  cancelScheduledMessages: async () => 0,
}));

const { updateJobAction, updateOneTimeExternalAssignmentAction } = await import("../../app/(app)/jobs/[id]/actions");
const { prisma } = await import("@/lib/prisma");

let clientId = "";
let clientPhone = "";

beforeAll(async () => {
  await prisma.organization.upsert({
    where: { id: ORG_ID },
    update: { clientStatusWhatsApp: true },
    create: { id: ORG_ID, name: "Job Transition Test Org", slug: "job-transition-test-org" },
  });
  await prisma.user.upsert({
    where: { id: ADMIN.id },
    update: { orgId: ORG_ID, role: "ADMIN", isActive: true },
    create: { id: ADMIN.id, name: ADMIN.name, email: ADMIN.email, orgId: ORG_ID, role: "ADMIN" },
  });
  clientPhone = `+256702${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
  const client = await prisma.client.create({ data: { fullName: "Transition Test", phone: clientPhone, orgId: ORG_ID } });
  clientId = client.id;
});
beforeEach(() => {
  sent.length = 0;
});

async function job(status: "IN_REPAIR" | "DIAGNOSING" | "REFERRED" | "READY_FOR_PICKUP", clientBill: number | null = null) {
  return prisma.job.create({
    data: {
      jobNumber: `T-MOVE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      orgId: ORG_ID, branchId: await mainBranch(prisma, ORG_ID),
      clientId,
      createdById: ADMIN.id,
      brand: "Test",
      model: "Device",
      deviceType: "PHONE_ANDROID",
      serviceType: "HARDWARE",
      issueDescription: "Test",
      status,
      clientBill,
    },
    select: { id: true, updatedAt: true },
  });
}

async function history(jobId: string) {
  return prisma.jobStatusHistory.findMany({ where: { jobId }, select: { fromStatus: true, toStatus: true }, orderBy: { changedAt: "asc" } });
}

describe("a status change from the job form", () => {
  it("records history and messages the client", async () => {
    const j = await job("IN_REPAIR", 80_000);
    const fd = new FormData();
    fd.set("jobId", j.id);
    fd.set("expectedUpdatedAt", j.updatedAt.toISOString());
    fd.set("nextStatus", "READY_FOR_PICKUP");
    const res = await updateJobAction(fd);
    expect(res.error ?? "(no error)").toBe("(no error)");

    expect(await history(j.id)).toEqual([{ fromStatus: "IN_REPAIR", toStatus: "READY_FOR_PICKUP" }]);
    expect(sent.filter((m) => m.jobId === j.id && m.to === clientPhone)).toHaveLength(1);
  });

  it("completing sets the completion date and issues the invoice", async () => {
    const j = await job("READY_FOR_PICKUP", 120_000);
    const fd = new FormData();
    fd.set("jobId", j.id);
    fd.set("expectedUpdatedAt", j.updatedAt.toISOString());
    fd.set("nextStatus", "COMPLETED");
    const res = await updateJobAction(fd);
    expect(res.error ?? "(no error)").toBe("(no error)");

    const row = await prisma.job.findUniqueOrThrow({ where: { id: j.id }, select: { status: true, completedAt: true, workDone: true } });
    expect(row.status).toBe("COMPLETED");
    expect(row.completedAt).not.toBeNull();
    expect(row.workDone).toContain("No parts recorded as fitted");
    expect(await prisma.invoice.count({ where: { jobId: j.id } })).toBe(1);
    expect(await history(j.id)).toEqual([{ fromStatus: "READY_FOR_PICKUP", toStatus: "COMPLETED" }]);
  });
});

describe("a status change from the one-time external assignment", () => {
  function outsourcing(jobId: string, updatedAt: Date, status?: string) {
    const fd = new FormData();
    fd.set("jobId", jobId);
    fd.set("expectedUpdatedAt", updatedAt.toISOString());
    fd.set("technicianName", "Outside Tech");
    fd.set("phone", "+256700111222");
    fd.set("assignedDate", "2026-12-03");
    if (status) fd.set("outsourcingStatus", status);
    return updateOneTimeExternalAssignmentAction(fd);
  }

  // Outsourcing is not the client's business (owner 2026-12-08, finding 74).
  it("now records history and tells the client nothing", async () => {
    const j = await job("DIAGNOSING");
    const res = await outsourcing(j.id, j.updatedAt);
    expect("error" in res ? res.error : "(no error)").toBe("(no error)");

    expect((await prisma.job.findUniqueOrThrow({ where: { id: j.id }, select: { status: true } })).status).toBe("REFERRED");
    expect(await history(j.id)).toEqual([{ fromStatus: "DIAGNOSING", toStatus: "REFERRED" }]);
    expect(sent.filter((m) => m.jobId === j.id)).toHaveLength(0);
  });

  it("refuses a move the lifecycle does not allow, and saves nothing", async () => {
    const j = await job("REFERRED");
    const res = await outsourcing(j.id, j.updatedAt, "RETURNED_FROM_EXTERNAL");
    expect("error" in res ? res.error : null).toBe("Invalid status transition");

    expect((await prisma.job.findUniqueOrThrow({ where: { id: j.id }, select: { status: true } })).status).toBe("REFERRED");
    expect(await prisma.oneTimeExternalTechAssignment.count({ where: { jobId: j.id } })).toBe(0);
    expect(sent).toHaveLength(0);
  });
});
