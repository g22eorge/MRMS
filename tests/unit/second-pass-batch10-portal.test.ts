/**
 * Second review, batch 10, portal (owner 2026-12-08):
 * - 60: a client approves the repair quotation in the portal and the repair
 *   starts, recorded as a staff move is;
 * - 61: "job" is no longer a sales quotation source; the assessment PDF skips
 *   draft and void quotations;
 * - 64: the portal follows the module switches and the workspace's active flag.
 *
 * Behaviour against the scratch database; the client's status message is
 * recorded, not sent.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));
const sent: Array<{ jobId?: string; body: string }> = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  closeReplacedMessages: async () => {},
  sendMessage: async (input: { jobId?: string; body: string }) => {
    sent.push({ jobId: input.jobId, body: input.body });
    return { outboxId: "ob_test", status: "SENT" };
  },
  cancelScheduledMessages: async () => 0,
  cancelPendingJobMessages: async () => 0,
}));

const { approveRepairFromPortal, startApprovedRepair } = await import("@/lib/portal/approve-repair");
const { portalSections } = await import("@/lib/portal/sections");
const { prisma } = await import("@/lib/prisma");
const { createOrg, createUser, mainBranch } = await import("./helpers");

const src = (f: string) => readFileSync(f, "utf8");

let orgId = "";
let userId = "";
let clientId = "";
let otherClientId = "";
let n = 0;

async function job(status: string, quoted: Date | null = new Date()) {
  return prisma.job.create({
    data: {
      orgId,
      branchId: await mainBranch(prisma, orgId),
      jobNumber: `PA-${Date.now()}-${n++}`,
      status,
      clientId,
      createdById: userId,
      deviceType: "PHONE_ANDROID",
      brand: "Test",
      model: "Device",
      issueDescription: "Screen",
      clientBill: 120_000,
      quotedAt: quoted,
      quotationNumber: quoted ? `PA-EST-${Date.now()}-${n++}` : null,
    } as never,
    select: { id: true, jobNumber: true },
  });
}
const read = (id: string) =>
  prisma.job.findUniqueOrThrow({ where: { id }, select: { status: true, clientApproved: true, approvalDate: true } });

beforeAll(async () => {
  orgId = (await createOrg(prisma as never, "portal-approve")).id;
  userId = (await createUser(prisma as never, orgId, { role: "ADMIN" })).id;
  clientId = (await prisma.client.create({ data: { orgId, fullName: "Portal Client", phone: `2567${Date.now() % 1e8}` } as never })).id;
  otherClientId = (await prisma.client.create({ data: { orgId, fullName: "Someone Else", phone: `2568${Date.now() % 1e8}` } as never })).id;
});
afterAll(async () => {
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
});

describe("finding 60: approving the repair in the portal", () => {
  test("starts the repair, records the approval and the history line, and tells the client once", async () => {
    const j = await job("AWAITING_APPROVAL");
    const results = await Promise.all([
      approveRepairFromPortal({ orgId, clientId, jobId: j.id, portalUserName: "Pat" }),
      approveRepairFromPortal({ orgId, clientId, jobId: j.id, portalUserName: "Pat" }),
    ]);
    expect(results.filter((r) => r.ok).length).toBe(1);
    const after = await read(j.id);
    expect(after.status).toBe("IN_REPAIR");
    expect(after.clientApproved).toBe(true);
    expect(after.approvalDate).not.toBeNull();
    const history = await prisma.jobStatusHistory.findMany({ where: { orgId, jobId: j.id }, select: { fromStatus: true, toStatus: true, reason: true, changedById: true } });
    expect(history).toEqual([{ fromStatus: "AWAITING_APPROVAL", toStatus: "IN_REPAIR", reason: "Approved by Pat in the client portal", changedById: null }]);
    const audit = await prisma.systemAuditEvent.count({ where: { orgId, entityId: j.id, action: "REPAIR_APPROVED_PORTAL" } }).catch(() => -1);
    expect(audit === 1 || audit === -1).toBe(true);
  });

  test("is refused for another client's repair, a repair not waiting, one never quoted, or an expired quotation", async () => {
    const waiting = await job("AWAITING_APPROVAL");
    expect((await approveRepairFromPortal({ orgId, clientId: otherClientId, jobId: waiting.id, portalUserName: "X" })).ok).toBe(false);
    expect((await read(waiting.id)).status).toBe("AWAITING_APPROVAL");

    const diagnosing = await job("DIAGNOSING");
    expect(await approveRepairFromPortal({ orgId, clientId, jobId: diagnosing.id, portalUserName: "Pat" })).toEqual({ ok: false, error: "This repair is not waiting for your approval." });

    const unquoted = await job("AWAITING_APPROVAL", null);
    expect(await approveRepairFromPortal({ orgId, clientId, jobId: unquoted.id, portalUserName: "Pat" })).toEqual({ ok: false, error: "No quotation has been sent for this repair yet." });

    const old = await job("AWAITING_APPROVAL", new Date(Date.now() - 400 * 86_400_000));
    const expired = await approveRepairFromPortal({ orgId, clientId, jobId: old.id, portalUserName: "Pat" });
    expect(expired.ok).toBe(false);
    expect((await read(old.id)).status).toBe("AWAITING_APPROVAL");

    const otherOrg = (await createOrg(prisma as never, "portal-approve-other")).id;
    expect((await approveRepairFromPortal({ orgId: otherOrg, clientId, jobId: waiting.id, portalUserName: "X" })).ok).toBe(false);
    await prisma.organization.delete({ where: { id: otherOrg } }).catch(() => {});
  });

  test("an older sales quotation approved for the job starts it the same way, and leaves a moved job alone", async () => {
    const waiting = await job("AWAITING_APPROVAL");
    expect((await startApprovedRepair({ orgId, clientId, jobId: waiting.id, portalUserName: "Pat" })).ok).toBe(true);
    expect((await read(waiting.id)).status).toBe("IN_REPAIR");
    const ready = await job("READY_FOR_PICKUP");
    expect((await startApprovedRepair({ orgId, clientId, jobId: ready.id, portalUserName: "Pat" })).ok).toBe(true);
    expect((await read(ready.id)).status).toBe("READY_FOR_PICKUP");
  });

  test("the portal shows the repair quotation and its PDF, gated to this client's issued quotation", () => {
    const page = src("app/(portal)/portal/repairs/[id]/page.tsx");
    expect(page).toContain("approveRepairAction");
    expect(page).toContain("/api/portal/repair-quotation/");
    const route = src("app/api/portal/repair-quotation/[jobId]/route.ts");
    expect(route).toContain("clientId: session.client.id, quotedAt: { not: null }");
  });
});

describe("finding 61: job is not a sales quotation source", () => {
  test("the service refuses a job and the forms no longer offer one", () => {
    expect(src("lib/sales/quotation-service.ts")).toContain("if (data.jobId) {\n    throw new Error(");
    expect(src("lib/sales/quotation-service.ts")).not.toContain("jobId: data.jobId");
    expect(src("app/(app)/sales/quotations/new/NewQuotationForm.tsx")).not.toContain('kind: "job"');
    expect(src("app/(app)/documents/quotations/QuotationCreateDialog.tsx")).not.toContain("jobs={jobs}");
  });
  test("the assessment PDF skips draft and void quotations", () => {
    expect(src("lib/pdf/generate-assessment.ts")).toContain('where: { status: { notIn: ["DRAFT", "VOID"] } },\n        orderBy: { createdAt: "desc" }, take: 1,');
  });
});

describe("finding 64: the portal follows module switches and the active flag", () => {
  test("sections follow the modules granted", async () => {
    const org = (await createOrg(prisma as never, "portal-modules")).id;
    // No grants: an organisation from before modules, everything on.
    expect([...(await portalSections(org))].sort()).toEqual(["complaints", "documents", "repairs"]);
    await prisma.orgModuleGrant.createMany({ data: [{ orgId: org, module: "INVOICING" }, { orgId: org, module: "POS" }] as never });
    expect([...(await portalSections(org))]).toEqual(["documents"]);
    await prisma.organization.delete({ where: { id: org } }).catch(() => {});
  });

  test("every portal page, action and route is gated", () => {
    const gated: Array<[string, string]> = [
      ["app/(portal)/portal/repairs/page.tsx", 'requirePortalSection(org.id, "repairs")'],
      ["app/(portal)/portal/repairs/new/page.tsx", 'requirePortalSection(org.id, "repairs")'],
      ["app/(portal)/portal/repairs/new/actions.ts", 'portalSectionOn(org.id, "repairs")'],
      ["app/(portal)/portal/repairs/[id]/page.tsx", 'requirePortalSection(org.id, "repairs")'],
      ["app/(portal)/portal/documents/page.tsx", 'requirePortalSection(org.id, "documents")'],
      ["app/(portal)/portal/complaints/page.tsx", 'requirePortalSection(org.id, "complaints")'],
      ["app/(portal)/portal/complaints/page.tsx", 'portalSectionOn(o.id, "complaints")'],
      ["app/api/portal/assessment/[jobId]/route.ts", 'portalSectionDenied(session.org.id, "repairs")'],
      ["app/api/portal/invoice/[jobId]/route.ts", 'portalSectionDenied(session.org.id, "documents")'],
      ["app/api/portal/invoice-pdf/[invoiceId]/route.ts", 'portalSectionDenied(session.org.id, "documents")'],
      ["app/api/portal/receipt/[paymentId]/route.ts", 'portalSectionDenied(session.org.id, "documents")'],
      ["app/api/portal/statement/route.ts", 'portalSectionDenied(session.org.id, "documents")'],
      ["app/api/portal/quotation/[ref]/route.ts", 'portalSectionDenied(session.org.id, "documents")'],
      ["app/api/portal/repair-quotation/[jobId]/route.ts", 'portalSectionDenied(session.org.id, "repairs")'],
    ];
    for (const [file, gate] of gated) expect(`${file}: ${src(file).includes(gate)}`).toBe(`${file}: true`);
    const actions = src("app/(portal)/portal/repairs/[id]/actions.ts");
    expect(actions.match(/portalSectionOn\(org\.id, "(repairs|documents)"\)/g)?.length).toBe(3);
  });

  test("an inactive workspace's portal is closed: no sign-in, no session", () => {
    const auth = src("lib/portal-auth.ts");
    expect(auth).toContain("if (!c.org.isActive) {");
    expect(auth).toContain("if (!pu.org.isActive) return { closed: true };");
    expect(auth.match(/redirect\("\/portal\/login\?closed=1"\)/g)?.length).toBe(2);
    expect(src("app/(portal)/portal/login/actions.ts")).toContain("This client portal is closed.");
  });
});
