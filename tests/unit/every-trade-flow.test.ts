import { beforeAll, describe, expect, it, mock } from "bun:test";

/**
 * Every trade, one job each, from booking to the last payment, through the
 * same server actions staff use (trade templates). For each trade: the job is
 * booked with the trade's own questions, priced, a deposit taken, walked
 * through every stage (the client approves where the trade asks them to),
 * invoiced on handover, paid in full, and receipted; then the dashboard's
 * Today cards, Ask Duukar's figures and the receipt PDF are built for it.
 * Repair runs the same path to show it behaves as before.
 *
 * Against the scratch database. The session is mocked; client messages are
 * recorded, not sent, and none may speak of a device or a repair outside repair.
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

const { createJobAction } = await import("../../app/(app)/jobs/new/actions");
const { updateJobAction, recordClientPaymentAction } = await import("../../app/(app)/jobs/[id]/actions");
const { approveStageFromStatusLink } = await import("@/lib/trades/client-approval");
const { TRADE_TEMPLATES } = await import("@/lib/trades/templates");
const { tradeWorkspace } = await import("@/lib/trades/workspace");
const { loadOrgTrade } = await import("@/lib/trades/org-trade");
const { loadTodayCards } = await import("@/lib/trades/today");
const { copilotTradeBrief } = await import("@/lib/trades/copilot-brief");
const { buildBusinessDataPack } = await import("@/lib/ai/business-metrics");
const { renderPaymentReceiptPdf } = await import("@/lib/pdf/render-payment-receipt");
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
    create: { id: orgId, name: `Every trade ${tradeKey}`, slug: `every-trade-${tradeKey}-${RUN}`, tradeKey, clientStatusWhatsApp: true },
  });
  current = { id: `every-trade-admin-${tradeKey}`, email: `every-trade-${tradeKey}@example.invalid`, name: "Every Trade Admin", role: "ADMIN", orgId, permissions: [], accessMode: "FULL" };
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

async function book(orgId: string, devices: unknown[]): Promise<string> {
  const fd = new FormData();
  fd.set("fullName", "Every Trade Client");
  fd.set("phone", `+2567${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`);
  fd.set("devicesJson", JSON.stringify(devices));
  const res = await createJobAction({ error: null }, fd);
  expect(res.error ?? "(no error)").toBe("(no error)");
  expect(res.created?.length).toBe(1);
  const job = await prisma.job.findFirstOrThrow({ where: { orgId, id: res.created![0] }, select: { id: true } });
  return job.id;
}

async function finishAndCheckMoney(orgId: string, jobId: string) {
  const invoice = await prisma.invoice.findFirstOrThrow({
    where: { jobId },
    select: { id: true, totalAmount: true, status: true, lines: { select: { description: true } } },
  });
  expect(Number(invoice.totalAmount)).toBe(BILL);
  await pay(jobId, BILL - DEPOSIT, "BALANCE");
  const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { status: true, payments: { select: { id: true, kind: true } } } });
  expect(paid.status).toBe("PAID");
  expect(paid.payments).toHaveLength(2);
  // Each payment has its receipt, and the receipt prints.
  expect(await prisma.receipt.count({ where: { orgId, paymentId: { in: paid.payments.map((p) => p.id) } } })).toBe(2);
  const pdf = await renderPaymentReceiptPdf(orgId, paid.payments[0].id, { baseCurrency: "UGX", receivedByFallback: null });
  expect(pdf.ok).toBe(true);
  // Ask Duukar's figures build for the business.
  const figures = await buildBusinessDataPack(orgId, new Date());
  expect(figures).toBeTruthy();
  return invoice.lines.map((l) => l.description);
}

beforeAll(() => {
  sent.length = 0;
});

describe("every trade, from booking to the last payment", () => {
  for (const template of TRADE_TEMPLATES.filter((t) => t.stages !== null)) {
    it(`${template.name}`, async () => {
      const orgId = `org_every_trade_${template.key}_${RUN}`;
      await asAdminOf(orgId, template.key);
      const trade = await loadOrgTrade(orgId);
      const ws = tradeWorkspace(template.key)!;
      const stages = trade.stages!;
      const fields = trade.template.intakeFields as readonly Field[];

      // Booked in with the trade's own questions, as the job form sends them.
      const details = Object.fromEntries(fields.map((f) => [f.key, answer(f)]));
      const main = fields.find((f) => f.required);
      const jobId = await book(orgId, [{
        deviceType: "OTHER",
        brand: template.words.item.charAt(0).toUpperCase() + template.words.item.slice(1),
        model: main ? details[main.key] : template.words.item,
        serialOrImei: template.identifierField ? details[template.identifierField] : "",
        issueDescription: `Test booking for ${template.name}`,
        details,
      }]);
      const booked = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true, status: true, intakeDetails: true } });
      expect(booked.stageKey).toBe(stages[0].key);
      expect(booked.status).toBe(stages[0].phase);
      expect(booked.intakeDetails).toEqual(details);

      // Priced and a deposit taken; the deposit lands on the job's invoice.
      await save(jobId, { clientBill: String(BILL) });
      await pay(jobId, DEPOSIT, "DEPOSIT");

      // Every stage in order; the client approves where the trade asks them to.
      for (const stage of stages.slice(1)) {
        const here = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true } });
        if (here.stageKey && ws.clientApproves.includes(here.stageKey)) {
          expect(await approveStageFromStatusLink(jobId)).toEqual({ ok: true });
        } else {
          await save(jobId, { nextStage: stage.key });
        }
        const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true, status: true } });
        expect({ stage: row.stageKey, status: row.status }).toEqual({ stage: stage.key, status: stage.phase });
      }

      const lines = await finishAndCheckMoney(orgId, jobId);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.at(-1)!.startsWith(ws.lineWord)).toBe(true);

      // The dashboard's cards and Ask Duukar's brief build for the trade.
      await loadTodayCards(orgId, ws, stages);
      expect(copilotTradeBrief(trade.template, stages)).toContain(template.name);

      // The client heard in the trade's words.
      const toClient = sent.filter((m) => m.jobId === jobId);
      expect(toClient.length).toBeGreaterThan(0);
      // A garage and an appliance shop do repair; no trade has a "device".
      const repairs = template.key === "appliance" || template.key === "garage";
      for (const m of toClient) expect(m.body.toLowerCase()).not.toMatch(repairs ? /\bdevice/ : /\bdevice|\brepair/);
    }, 60_000);
  }
});

describe("repair, unchanged", () => {
  it("walks the repair statuses and invoices a repair line", async () => {
    const orgId = `org_every_trade_repair_${RUN}`;
    await asAdminOf(orgId, "repair");
    const jobId = await book(orgId, [{
      deviceType: "PHONE_ANDROID", brand: "Samsung", model: "A12", serialOrImei: `SN${RUN}`,
      issueDescription: "Screen cracked after a fall", serviceType: "HARDWARE",
    }]);
    const booked = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true, status: true } });
    expect(booked).toEqual({ stageKey: null, status: "RECEIVED" });
    await save(jobId, { clientBill: String(BILL) });
    await pay(jobId, DEPOSIT, "DEPOSIT");
    for (const status of ["DIAGNOSING", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"]) {
      await save(jobId, { nextStatus: status });
      const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true, status: true } });
      expect(row).toEqual({ stageKey: null, status: status as never });
    }
    const lines = await finishAndCheckMoney(orgId, jobId);
    expect(lines).toEqual(["Repair — Samsung A12"]);
  }, 60_000);
});

describe("a delivery handed over with money still owed", () => {
  it("lands a trade job on its finishing stage, as a field delivery does", async () => {
    const orgId = `org_every_trade_furniture_${RUN}`;
    await asAdminOf(orgId, "furniture");
    const stages = (await loadOrgTrade(orgId)).stages!;
    const ready = stages.find((s) => s.phase === "READY_FOR_PICKUP")!;
    const finish = stages.find((s) => s.phase === "COMPLETED")!;
    const fields = (await loadOrgTrade(orgId)).template.intakeFields as readonly Field[];
    const details = Object.fromEntries(fields.map((f) => [f.key, answer(f)]));
    const jobId = await book(orgId, [{ deviceType: "OTHER", brand: "Piece", model: "Sofa", issueDescription: "Three seater sofa", details }]);
    await save(jobId, { clientBill: String(BILL) });
    await prisma.job.update({ where: { id: jobId }, data: { status: ready.phase, stageKey: ready.key } });
    await save(jobId, { nextStatus: "DELIVERED", deliveryMethod: "DELIVERY" });
    const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { status: true, stageKey: true } });
    expect(row).toEqual({ status: "DELIVERED", stageKey: finish.key });
  }, 60_000);
});
