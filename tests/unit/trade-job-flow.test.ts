import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { mainBranch } from "./helpers";

/**
 * A trade's job from booking to invoice, against the scratch database (trade
 * workspaces). A printer's order walks every stage through the staff form, the
 * client approves the proof from the status link, and the finished order is
 * invoiced in the trade's own words. An installer's quote approved in the
 * portal lands on the next stage. Shared repair message templates do not
 * reach a trade. The session is mocked; client messages are recorded, not sent.
 */

process.env.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET ?? "test-secret";

const ORG_ID = "org_trade_job_flow_test";
const ADMIN = {
  id: "trade-flow-test-admin",
  email: "trade-flow-admin@example.invalid",
  name: "Trade Flow Admin",
  role: "ADMIN" as const,
  orgId: ORG_ID,
  permissions: [] as string[],
  accessMode: "FULL" as const,
};

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));
mock.module("@/lib/deployment-context", () => ({
  getDeploymentContext: async () => ({ mode: "COMMERCIAL_MULTI_TENANT", fixedOrgId: null }),
}));
mock.module("@/lib/platform-admin", () => ({ checkIsPlatformAdmin: () => false }));
mock.module("@/lib/session", () => ({
  getCurrentUserRole: async () => ({
    session: { id: "sess-trade-flow", userId: ADMIN.id, user: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) },
    user: ADMIN,
  }),
  getCurrentUserRoleOptional: async () => ({ session: null, user: null }),
}));
const sent: Array<{ to: string; jobId?: string; body: string }> = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  closeReplacedMessages: async () => {},
  sendMessage: async (input: { to: string; jobId?: string; body: string }) => {
    sent.push({ to: input.to, jobId: input.jobId, body: input.body });
    return { outboxId: "ob_test", status: "SENT" };
  },
  cancelScheduledMessages: async () => 0,
  cancelPendingJobMessages: async () => 0,
}));

const { updateJobAction } = await import("../../app/(app)/jobs/[id]/actions");
const { approveStageFromStatusLink } = await import("@/lib/trades/client-approval");
const { approveRepairFromPortal } = await import("@/lib/portal/approve-repair");
const { getCommunicationTemplate } = await import("@/lib/notifications/templates");
const { tradeTemplate } = await import("@/lib/trades/templates");
const { prisma } = await import("@/lib/prisma");

const INSTALLER_ORG = "org_trade_flow_installer_test";
const REPAIR_ORG = "org_trade_flow_repair_test";
let clientId = "";
let installerClientId = "";
const TEMPLATE_KEY = `TRADE_FLOW_TEST_${Date.now()}`;

beforeAll(async () => {
  await prisma.organization.upsert({
    where: { id: ORG_ID },
    update: { tradeKey: "printing", clientStatusWhatsApp: true },
    create: { id: ORG_ID, name: "Trade Flow Printers", slug: "trade-flow-printers", tradeKey: "printing", clientStatusWhatsApp: true },
  });
  await prisma.organization.upsert({
    where: { id: INSTALLER_ORG },
    update: { tradeKey: "installer" },
    create: { id: INSTALLER_ORG, name: "Trade Flow Installers", slug: "trade-flow-installers", tradeKey: "installer" },
  });
  await prisma.organization.upsert({
    where: { id: REPAIR_ORG },
    update: {},
    create: { id: REPAIR_ORG, name: "Trade Flow Repairs", slug: "trade-flow-repairs" },
  });
  await prisma.user.upsert({
    where: { id: ADMIN.id },
    update: { orgId: ORG_ID, role: "ADMIN", isActive: true },
    create: { id: ADMIN.id, name: ADMIN.name, email: ADMIN.email, orgId: ORG_ID, role: "ADMIN" },
  });
  const phone = `+256703${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
  clientId = (await prisma.client.create({ data: { fullName: "Flow Client", phone, orgId: ORG_ID } })).id;
  installerClientId = (await prisma.client.create({ data: { fullName: "Site Owner", phone: `${phone}1`, orgId: INSTALLER_ORG } })).id;
  // A shared template in repair words, as duukar.com holds.
  await prisma.communicationTemplate.create({
    data: { key: TEMPLATE_KEY, label: "Trade flow test", channel: "WHATSAPP", body: "Hi {customerName}, we have your device.", isActive: true } as never,
  });
});
afterAll(async () => {
  await prisma.communicationTemplate.deleteMany({ where: { key: TEMPLATE_KEY } }).catch(() => {});
});
beforeEach(() => {
  sent.length = 0;
});

async function stagedJob(orgId: string, stageKey: string, status: string, extra: Record<string, unknown> = {}) {
  return prisma.job.create({
    data: {
      jobNumber: `T-FLOW-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      orgId,
      branchId: await mainBranch(prisma, orgId),
      clientId: orgId === ORG_ID ? clientId : installerClientId,
      createdById: ADMIN.id,
      brand: "Order",
      model: "Business cards",
      deviceType: "OTHER",
      serviceType: "HARDWARE",
      issueDescription: "500 cards, two sided",
      status,
      stageKey,
      intakeDetails: { product: "Business cards", quantity: "500" },
      ...extra,
    } as never,
    select: { id: true, jobNumber: true },
  });
}

async function moveTo(jobId: string, stageKey: string) {
  const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { updatedAt: true } });
  const fd = new FormData();
  fd.set("jobId", jobId);
  fd.set("expectedUpdatedAt", row.updatedAt.toISOString());
  fd.set("nextStage", stageKey);
  const res = await updateJobAction(fd);
  expect(res.error ?? "(no error)").toBe("(no error)");
}

describe("a printer's order from booking to invoice", () => {
  it("walks the stages, takes the proof approval from the status link, and invoices in the trade's words", async () => {
    const stages = tradeTemplate("printing").stages!;
    const job = await stagedJob(ORG_ID, "brief", "RECEIVED", { clientBill: 150_000 });
    await prisma.quotation.create({
      data: {
        orgId: ORG_ID, branchId: await mainBranch(prisma, ORG_ID), jobId: job.id, clientId, quoteNumber: `Q-FLOW-${Date.now()}`, status: "SENT",
        subtotal: 150_000, totalAmount: 150_000, currency: "UGX",
      } as never,
    });

    for (const stage of stages.slice(1)) {
      if (stage.key === "printing") {
        // The proof is approved by the client, not by staff.
        expect(await approveStageFromStatusLink(job.id)).toEqual({ ok: true });
        // A second tap changes nothing.
        expect((await approveStageFromStatusLink(job.id)).ok).toBe(false);
      } else {
        await moveTo(job.id, stage.key);
      }
      const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id }, select: { stageKey: true, status: true } });
      expect(row).toEqual({ stageKey: stage.key, status: stage.phase });
    }

    const done = await prisma.job.findUniqueOrThrow({ where: { id: job.id }, select: { clientApproved: true, completedAt: true } });
    expect(done.clientApproved).toBe(true);
    expect(done.completedAt).not.toBeNull();
    const quote = await prisma.quotation.findFirstOrThrow({ where: { jobId: job.id }, select: { status: true } });
    expect(quote.status).toBe("ACCEPTED");

    const invoice = await prisma.invoice.findFirstOrThrow({ where: { jobId: job.id }, select: { lines: { select: { description: true } } } });
    expect(invoice.lines.map((l) => l.description)).toEqual(["Printing, Business cards"]);

    // The client heard at each stage, never of a device or a repair.
    const toClient = sent.filter((m) => m.jobId === job.id);
    expect(toClient.length).toBeGreaterThan(0);
    for (const m of toClient) expect(m.body.toLowerCase()).not.toMatch(/device|repair/);
  });
});

describe("an installer's quote approved in the portal", () => {
  it("lands on the stage after the approval, not back on Quote approval", async () => {
    const job = await stagedJob(INSTALLER_ORG, "approval", "AWAITING_APPROVAL", { clientBill: 2_000_000, quotedAt: new Date(), quotationNumber: `EST-${Date.now()}` });
    const res = await approveRepairFromPortal({ orgId: INSTALLER_ORG, clientId: installerClientId, jobId: job.id, portalUserName: "Site Owner" });
    expect(res.ok).toBe(true);
    const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id }, select: { stageKey: true, status: true, clientApproved: true } });
    expect(row).toEqual({ stageKey: "materials", status: "WAITING_FOR_PARTS", clientApproved: true });
    expect((await approveRepairFromPortal({ orgId: INSTALLER_ORG, clientId: installerClientId, jobId: job.id, portalUserName: "Site Owner" })).ok).toBe(false);
  });
});

describe("shared message templates", () => {
  it("reach a repair business but not a business in another trade", async () => {
    expect(await getCommunicationTemplate(REPAIR_ORG, TEMPLATE_KEY, "WHATSAPP")).not.toBeNull();
    expect(await getCommunicationTemplate(ORG_ID, TEMPLATE_KEY, "WHATSAPP")).toBeNull();
  });
});
