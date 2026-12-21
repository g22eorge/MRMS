import { describe, expect, it, mock } from "bun:test";

/**
 * The five gaps a trade had against repair (trade workspaces), each through
 * the actions staff use: a site visit planned from the job, the service
 * reminder after handover, a tailor's fitting, a clearing agent's duty passed
 * on at cost, and a garage's insurer approval with its claim pack.
 *
 * Against the scratch database. The session is mocked; client messages are
 * recorded, not sent.
 */

process.env.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET ?? "test-secret";

type Admin = { id: string; email: string; name: string; role: "ADMIN"; orgId: string; permissions: string[]; accessMode: "FULL" };
let current: Admin;

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));
mock.module("@/lib/deployment-context", () => ({
  getDeploymentContext: async () => ({ mode: "COMMERCIAL_MULTI_TENANT", fixedOrgId: null }),
}));
mock.module("@/lib/platform-admin", () => ({ checkIsPlatformAdmin: () => false }));
mock.module("@/lib/session", () => ({
  getCurrentUserRole: async () => ({
    session: { id: `sess-${current.id}`, userId: current.id, user: current, expiresAt: new Date(Date.now() + 3_600_000) },
    user: current,
  }),
  getCurrentUserRoleOptional: async () => ({ session: null, user: null }),
}));
const sent: Array<{ to: string; jobId?: string; body: string; type?: string; sendAt?: Date | null }> = [];
const cancelled: Array<{ jobId?: string; types?: string[] }> = [];
mock.module("@/lib/notifications/whatsapp-outbox", () => ({
  closeReplacedMessages: async () => {},
  sendMessage: async (input: { to: string; jobId?: string; body: string; type?: string; sendAt?: Date | null }) => {
    sent.push({ to: input.to, jobId: input.jobId, body: input.body, type: input.type, sendAt: input.sendAt ?? null });
    return { outboxId: "ob_test", status: "SENT" };
  },
  cancelScheduledMessages: async (input: { jobId?: string; types?: string[] }) => {
    cancelled.push({ jobId: input.jobId, types: input.types });
    return 0;
  },
  cancelPendingJobMessages: async () => 0,
}));

const { createJobAction } = await import("../../app/(app)/jobs/new/actions");
const { updateJobAction, recordClientPaymentAction, clearCancelledBillAction } = await import("../../app/(app)/jobs/[id]/actions");
const { recordInsurerApprovalAction, setAppointmentAction, setPassThroughCostsAction } = await import("../../app/(app)/jobs/[id]/trade-actions");
const { tradeWorkspace } = await import("@/lib/trades/workspace");
const { loadOrgTrade } = await import("@/lib/trades/org-trade");
const { loadTodayCards } = await import("@/lib/trades/today");
const { serviceReminderAt } = await import("@/lib/trades/reminders");
const { readInsurerApproval } = await import("@/lib/trades/insurer");
const { prisma } = await import("@/lib/prisma");

const RUN = Date.now().toString(36);
const BILL = 300_000;
const DEPOSIT = 100_000;

type Field = { key: string; label: string; type: string; options?: readonly string[]; required?: boolean };

/** An answer of the right kind for each question, as a member of staff would give. */
function answer(field: Field): string {
  if (field.type === "select") return field.options?.[0] ?? "Other";
  if (field.type === "number") return "2";
  if (field.type === "date") return "2027-01-15";
  if (field.type === "yesno") return "No";
  return `Test ${field.label}`.slice(0, 40);
}

async function asAdminOf(orgId: string, tradeKey: string) {
  await prisma.organization.upsert({
    where: { id: orgId },
    update: { tradeKey, clientStatusWhatsApp: true },
    create: { id: orgId, name: `Trade gaps ${tradeKey}`, slug: `trade-gaps-${tradeKey}-${RUN}`, tradeKey, clientStatusWhatsApp: true },
  });
  current = { id: `trade-gaps-admin-${tradeKey}`, email: `trade-gaps-${tradeKey}@example.invalid`, name: "Trade Gaps Admin", role: "ADMIN", orgId, permissions: [], accessMode: "FULL" };
  await prisma.user.upsert({
    where: { id: current.id },
    update: { orgId, role: "ADMIN", isActive: true },
    create: { id: current.id, name: current.name, email: current.email, orgId, role: "ADMIN" },
  });
}

async function save(jobId: string, fields: Record<string, string>) {
  const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { updatedAt: true } });
  const fd = new FormData();
  fd.set("jobId", jobId);
  fd.set("expectedUpdatedAt", row.updatedAt.toISOString());
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const res = await updateJobAction(fd);
  expect(res.error ?? "(no error)").toBe("(no error)");
}

async function pay(jobId: string, amount: number, kind: string) {
  const fd = new FormData();
  fd.set("jobId", jobId);
  fd.set("amount", String(amount));
  fd.set("kind", kind);
  fd.set("method", "CASH");
  const res = await recordClientPaymentAction(fd);
  expect((res as { error?: string }).error ?? "(no error)").toBe("(no error)");
}

/** Book one job with answers to every question of the trade. */
async function bookFor(orgId: string, serial?: string, clientPhone?: string) {
  const trade = await loadOrgTrade(orgId);
  const fields = trade.template.intakeFields as readonly Field[];
  const details = Object.fromEntries(fields.map((f) => [f.key, answer(f)]));
  if (serial && trade.template.identifierField) details[trade.template.identifierField] = serial;
  const fd = new FormData();
  fd.set("fullName", "Trade Gaps Client");
  fd.set("phone", clientPhone ?? `+2567${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`);
  fd.set("devicesJson", JSON.stringify([{
    deviceType: "OTHER", brand: "Item", model: "Model", serialOrImei: serial ?? "", issueDescription: "Trade gaps test", details,
  }]));
  const res = await createJobAction({ error: null }, fd);
  expect(res.error ?? "(no error)").toBe("(no error)");
  return { jobId: res.created![0], details, stages: trade.stages! };
}

/** Walk the job stage by stage up to (and onto) the stage with this key. */
async function walkTo(jobId: string, stages: { key: string }[], key: string) {
  const here = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true } });
  const from = stages.findIndex((s) => s.key === here.stageKey);
  const to = stages.findIndex((s) => s.key === key);
  for (const stage of stages.slice(from + 1, to + 1)) await save(jobId, { nextStage: stage.key });
}

describe("site visits from a job", () => {
  it("every trade that goes out to a site plans its visit from the job", () => {
    expect(tradeWorkspace("equipment")?.siteVisit?.type).toBe("ONSITE_REPAIR");
    expect(tradeWorkspace("installer")?.siteVisit?.addressField).toBe("siteAddress");
    expect(tradeWorkspace("signs")?.siteVisit?.addressField).toBe("siteAddress");
    expect(tradeWorkspace("furniture")?.siteVisit?.type).toBe("DELIVERY");
    expect(tradeWorkspace("tailoring")?.siteVisit).toBeUndefined();
  });
});

describe("service reminders", () => {
  it("falls a week before the next service", () => {
    const at = serviceReminderAt(new Date("2027-01-10T09:00:00Z"), 3);
    expect(at.toISOString()).toBe("2027-04-03T09:00:00.000Z");
  });

  it("is scheduled on handover, and a new job for the same item calls it off", async () => {
    const orgId = `org_trade_gaps_equipment_${RUN}`;
    await asAdminOf(orgId, "equipment");
    const serial = `GEN-${RUN}`;
    const phone = `+2567${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const { jobId, stages } = await bookFor(orgId, serial, phone);
    await save(jobId, { clientBill: String(BILL) });
    await walkTo(jobId, stages, stages.at(-1)!.key);
    const reminder = sent.find((m) => m.jobId === jobId && m.type === "SERVICE_REMINDER");
    expect(reminder).toBeTruthy();
    expect(reminder!.body).toContain("next service");
    expect(reminder!.sendAt!.getTime()).toBeGreaterThan(Date.now() + 60 * 24 * 60 * 60 * 1000);

    cancelled.length = 0;
    await bookFor(orgId, serial, phone);
    expect(cancelled.some((c) => c.jobId === jobId && c.types?.includes("SERVICE_REMINDER"))).toBe(true);
  }, 60_000);
});

describe("a tailor's fitting", () => {
  it("is booked on the job, the client hears of it, and Today counts it", async () => {
    const orgId = `org_trade_gaps_tailoring_${RUN}`;
    await asAdminOf(orgId, "tailoring");
    const { jobId, stages } = await bookFor(orgId);
    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const local = `${soon.toISOString().slice(0, 10)}T10:30`;
    expect(await setAppointmentAction(jobId, local)).toEqual({ ok: true });
    const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { appointmentAt: true } });
    expect(row.appointmentAt).toBeTruthy();
    expect(sent.some((m) => m.jobId === jobId && m.type === "APPOINTMENT_BOOKED" && m.body.includes("fitting"))).toBe(true);
    expect(await setAppointmentAction(jobId, "not a date")).toEqual({ ok: false, error: "Pick a date and a time." });

    const cards = await loadTodayCards(orgId, tradeWorkspace("tailoring")!, stages);
    const fittings = cards.find((c) => c.title === "Fittings this week");
    expect(fittings?.count).toBeGreaterThanOrEqual(1);

    expect(await setAppointmentAction(jobId, null)).toEqual({ ok: true });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { appointmentAt: true } })).appointmentAt).toBeNull();
  }, 60_000);
});

describe("a clearing agent's duty and taxes", () => {
  it("goes on the invoice at cost with no VAT, and the bill grows by it", async () => {
    const orgId = `org_trade_gaps_clearing_${RUN}`;
    await asAdminOf(orgId, "clearing");
    const { jobId, stages } = await bookFor(orgId);
    await save(jobId, { clientBill: String(BILL) });
    expect(await setPassThroughCostsAction(jobId, [
      { label: "Import duty", amount: 80_000 },
      { label: "Port charges", amount: "20000" },
    ])).toEqual({ ok: true });
    const priced = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientBill: true } });
    expect(Number(priced.clientBill)).toBe(BILL + 100_000);
    // Saving again with one cost changed moves the bill by the change only.
    expect(await setPassThroughCostsAction(jobId, [
      { label: "Import duty", amount: 90_000 },
      { label: "Port charges", amount: 20_000 },
    ])).toEqual({ ok: true });
    expect(Number((await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientBill: true } })).clientBill)).toBe(BILL + 110_000);

    await pay(jobId, DEPOSIT, "DEPOSIT");
    await walkTo(jobId, stages, stages.at(-1)!.key);
    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { jobId },
      select: { totalAmount: true, lines: { select: { description: true, lineTotal: true, taxAmount: true } } },
    });
    expect(Number(invoice.totalAmount)).toBe(BILL + 110_000);
    const duty = invoice.lines.find((l) => l.description === "Import duty");
    expect(Number(duty?.lineTotal)).toBe(90_000);
    expect(Number(duty?.taxAmount ?? 0)).toBe(0);
    expect(invoice.lines.some((l) => l.description === "Port charges")).toBe(true);
  }, 60_000);
});

describe("a garage's insurance job", () => {
  it("records the insurer's approval and moves the job on", async () => {
    const orgId = `org_trade_gaps_garage_${RUN}`;
    await asAdminOf(orgId, "garage");
    const { jobId, stages } = await bookFor(orgId);
    // Not waiting for approval yet: refused.
    const early = await recordInsurerApprovalAction(jobId, { insurer: "Jubilee", reference: "CLM-1", amount: 250_000 });
    expect(early.ok).toBe(false);

    await walkTo(jobId, stages, "approval");
    expect(await recordInsurerApprovalAction(jobId, { insurer: "", reference: "CLM-1", amount: null })).toEqual({ ok: false, error: "Type the insurer's name." });
    expect(await recordInsurerApprovalAction(jobId, { insurer: "Jubilee Insurance", reference: "CLM-1", amount: "250000" })).toEqual({ ok: true });

    const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true, clientApproved: true, intakeDetails: true } });
    expect(row.stageKey).toBe(stages[stages.findIndex((s) => s.key === "approval") + 1].key);
    expect(row.clientApproved).toBe(true);
    const approval = readInsurerApproval(row.intakeDetails);
    expect(approval).toMatchObject({ insurer: "Jubilee Insurance", reference: "CLM-1", amount: 250_000 });
    // The booking's own answers stay as they were typed.
    expect((row.intakeDetails as Record<string, unknown>).insurer).toBe("Test Insurer");

    const history = await prisma.jobStatusHistory.findFirst({ where: { jobId, reason: { contains: "insurer" } }, select: { changedById: true } });
    expect(history?.changedById).toBe(current.id);

    // A second record finds it moved on.
    expect((await recordInsurerApprovalAction(jobId, { insurer: "Jubilee Insurance", reference: "CLM-1", amount: null })).ok).toBe(false);
  }, 60_000);

  it("is refused for a trade without insurers", async () => {
    const orgId = `org_trade_gaps_printing_${RUN}`;
    await asAdminOf(orgId, "printing");
    const { jobId } = await bookFor(orgId);
    expect(await recordInsurerApprovalAction(jobId, { insurer: "X", reference: "Y", amount: null })).toEqual({ ok: false, error: "This business does not record insurer approvals." });
  }, 60_000);
});

describe("a trade job cancelled after a deposit", () => {
  it("asks for no more money, keeps the deposit as credit, and saves the deposit as a deposit", async () => {
    const orgId = `org_trade_gaps_furniture_${RUN}`;
    await asAdminOf(orgId, "furniture");
    const { jobId } = await bookFor(orgId);
    await save(jobId, { clientBill: String(BILL) });
    await pay(jobId, DEPOSIT, "DEPOSIT");
    const payment = await prisma.payment.findFirstOrThrow({ where: { invoice: { jobId } }, select: { kind: true } });
    expect(payment.kind).toBe("DEPOSIT");

    await save(jobId, { nextStatus: "CLOSED" });
    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { jobId },
      select: { status: true, creditNotes: { select: { reason: true, totalAmount: true } } },
    });
    const { CANCEL_CREDIT_REASON } = await import("@/lib/trades/cancel-credit");
    expect(invoice.creditNotes.map((c) => c.reason)).toContain(CANCEL_CREDIT_REASON);
    expect(invoice.status).toBe("PAID");
  });

  it("lets a manager clear the bill of a job cancelled without the credit", async () => {
    const orgId = `org_trade_gaps_furniture_${RUN}`;
    await asAdminOf(orgId, "furniture");
    const { jobId } = await bookFor(orgId);
    await save(jobId, { clientBill: String(BILL) });
    await pay(jobId, DEPOSIT, "DEPOSIT");
    // Closed before the credit existed: the invoice still asks for money.
    await prisma.job.update({ where: { id: jobId }, data: { status: "CLOSED" } });
    const fd = new FormData();
    fd.set("jobId", jobId);
    expect(await clearCancelledBillAction(fd)).toEqual({ ok: true });
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { jobId }, select: { status: true } });
    expect(invoice.status).toBe("PAID");
    // A second press finds nothing left to clear.
    expect((await clearCancelledBillAction(fd)).ok).toBe(false);
  });

  it("leaves the bill alone when someone who cannot issue credit notes cancels", async () => {
    const { creditCancelledTradeJob } = await import("@/lib/trades/cancel-credit");
    const orgId = `org_trade_gaps_furniture_${RUN}`;
    const techId = `trade-gaps-tech-${RUN}`;
    await prisma.user.upsert({
      where: { id: techId },
      update: { orgId, role: "TECHNICIAN_INTERNAL" },
      create: { id: techId, name: "Trade Gaps Tech", email: `trade-gaps-tech-${RUN}@example.invalid`, orgId, role: "TECHNICIAN_INTERNAL" },
    });
    expect(await creditCancelledTradeJob({ orgId, jobId: "none", actorUserId: techId })).toBe("NOT_ALLOWED");
  });

  it("leaves a repair shop's cancelled jobs as they always were", async () => {
    const { creditCancelledTradeJob } = await import("@/lib/trades/cancel-credit");
    const orgId = `org_trade_gaps_repair_${RUN}`;
    await prisma.organization.upsert({ where: { id: orgId }, update: {}, create: { id: orgId, name: "Repair shop", slug: `trade-gaps-repair-${RUN}`, tradeKey: "repair" } });
    expect(await creditCancelledTradeJob({ orgId, jobId: "none", actorUserId: "someone" })).toBe("REPAIR");
  });
});
