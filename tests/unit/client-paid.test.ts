import { beforeAll, describe, expect, it, mock } from "bun:test";
import { mainBranch } from "./helpers";

/**
 * ADR-006 decision 2: "client paid" follows the job's invoice. Job.clientPaid
 * is written only by the payment sync; nothing owed counts as paid; a job
 * finished with no charge gets a PAID zero invoice; the job form cannot set
 * the flag by hand.
 *
 * Drives the real updateJobAction with the session mocked, the same harness
 * as diagnosis-first-save.test.ts, against the scratch database.
 */

process.env.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET ?? "test-secret";

const ORG_ID = "org_client_paid_test";
const ADMIN = {
  id: "client-paid-test-admin",
  email: "client-paid-admin@example.invalid",
  name: "Client Paid Admin",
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
    session: { id: "sess-client-paid", userId: ADMIN.id, user: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) },
    user: ADMIN,
  }),
  getCurrentUserRoleOptional: async () => ({ session: null, user: null }),
}));
// Client messages are not under test; keep them off the network.
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  closeReplacedMessages: async () => {},
  cancelScheduledMessages: async () => 0,
  sendMessage: async () => ({ outboxId: "ob_test", status: "SENT" }),
}));

const { updateJobAction } = await import("../../app/(app)/jobs/[id]/actions");
const { issueJobInvoice } = await import("@/lib/commercial/job-invoice");
const { prisma } = await import("@/lib/prisma");

let clientId = "";

beforeAll(async () => {
  await prisma.organization.upsert({
    where: { id: ORG_ID },
    update: {},
    create: { id: ORG_ID, name: "Client Paid Test Org", slug: "client-paid-test-org" },
  });
  await prisma.user.upsert({
    where: { id: ADMIN.id },
    update: { orgId: ORG_ID, role: "ADMIN", isActive: true },
    create: { id: ADMIN.id, name: ADMIN.name, email: ADMIN.email, orgId: ORG_ID, role: "ADMIN" },
  });
  const client = await prisma.client.create({
    data: { fullName: "Client Paid Test", phone: `+256701${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`, orgId: ORG_ID },
  });
  clientId = client.id;
});

async function job(status: "IN_REPAIR" | "READY_FOR_PICKUP", clientBill: number | null) {
  return prisma.job.create({
    data: {
      jobNumber: `T-PAID-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      orgId: ORG_ID, branchId: await mainBranch(prisma, ORG_ID),
      clientId,
      createdById: ADMIN.id,
      brand: "Test",
      model: "Device",
      deviceType: "PHONE_ANDROID",
      issueDescription: "Test",
      status,
      clientBill,
    },
    select: { id: true, updatedAt: true },
  });
}

async function move(j: { id: string; updatedAt: Date }, fields: Record<string, string>) {
  const fd = new FormData();
  fd.set("jobId", j.id);
  fd.set("expectedUpdatedAt", j.updatedAt.toISOString());
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return updateJobAction(fd);
}

async function state(jobId: string) {
  const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientPaid: true, clientBill: true } });
  const invoice = await prisma.invoice.findFirst({ where: { jobId }, select: { status: true, totalAmount: true } });
  // Plain values: Prisma's result objects carry extra symbol keys.
  return {
    clientPaid: row.clientPaid,
    clientBill: row.clientBill,
    invoice: invoice ? { status: invoice.status, totalAmount: Number(invoice.totalAmount) } : null,
  };
}

describe("client paid follows the invoice", () => {
  it("a zero invoice counts as paid", async () => {
    const j = await job("READY_FOR_PICKUP", 0);
    const issued = await issueJobInvoice({ orgId: ORG_ID, jobId: j.id, actorUserId: ADMIN.id });
    expect(issued.ok).toBe(true);
    expect(await state(j.id)).toMatchObject({ clientPaid: true, invoice: { status: "PAID", totalAmount: 0 } });
  });

  it("completing a no-charge job leaves it paid, through a zero invoice", async () => {
    const j = await job("READY_FOR_PICKUP", 0);
    const res = await move(j, { nextStatus: "COMPLETED" });
    expect(res.error ?? "(no error)").toBe("(no error)");
    expect(await state(j.id)).toMatchObject({ clientPaid: true, invoice: { status: "PAID", totalAmount: 0 } });
  });

  it("closing an unrepairable job with no bill issues a zero invoice and is paid", async () => {
    const j = await job("IN_REPAIR", null);
    const res = await move(j, { nextStatus: "CLOSED", workflowReason: "UNREPAIRABLE" });
    expect(res.error ?? "(no error)").toBe("(no error)");
    expect(await state(j.id)).toMatchObject({ clientPaid: true, clientBill: 0, invoice: { status: "PAID", totalAmount: 0 } });
  });

  it("closing with a bill on record does not mark the client paid", async () => {
    const j = await job("IN_REPAIR", 50_000);
    const res = await move(j, { nextStatus: "CLOSED", workflowReason: "UNREPAIRABLE" });
    expect(res.error ?? "(no error)").toBe("(no error)");
    expect((await state(j.id)).clientPaid).toBe(false);
  });

  it("the job form cannot mark a client paid by hand", async () => {
    const j = await job("READY_FOR_PICKUP", 50_000);
    await move(j, { clientPaid: "true", clientPaymentRef: "CASH-123" });
    const row = await prisma.job.findUniqueOrThrow({ where: { id: j.id }, select: { clientPaid: true, clientPaymentRef: true } });
    expect(row).toEqual({ clientPaid: false, clientPaymentRef: null });
  });
});
