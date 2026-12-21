import { describe, expect, it, mock } from "bun:test";

/**
 * A trade typed at sign up that is not on the list (lib/trades/new-trade):
 * Ask Duukar's draft is cleaned before it is saved, a similar name reuses the
 * saved trade, a listed trade's plain name goes to that trade, and a business
 * given the new trade books, moves, invoices and messages in its own words.
 *
 * Against the scratch database. The session and Ask Duukar are mocked.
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
const { updateJobAction, recordClientPaymentAction } = await import("../../app/(app)/jobs/[id]/actions");
const nt = await import("@/lib/trades/new-trade");
const { resolveTypedTrade } = await import("@/lib/trades/draft-trade");
const { giveNewTrade, listNewTrades, publicNewTrades, setNewTradeStatus } = await import("@/lib/trades/new-trade-server");
const { loadOrgTrade } = await import("@/lib/trades/org-trade");
const { prisma } = await import("@/lib/prisma");

const RUN = Date.now().toString(36);
const BILL = 300_000;
const DEPOSIT = 100_000;


async function asAdminOf(orgId: string, tradeKey: string) {
  await prisma.organization.upsert({
    where: { id: orgId },
    update: { tradeKey, clientStatusWhatsApp: true },
    create: { id: orgId, name: `New trade ${tradeKey}`, slug: `new-trade-${tradeKey}-${RUN}`, tradeKey, clientStatusWhatsApp: true },
  });
  current = { id: `new-trade-admin-${tradeKey}`, email: `new-trade-${tradeKey}@example.invalid`, name: "New Trade Admin", role: "ADMIN", orgId, permissions: [], accessMode: "FULL" };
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


/** What Ask Duukar answers for a bakery. */
const BAKERY = {
  baseKey: "printing",
  sameAsListed: false,
  words: { item: "cake", items: "cakes", worker: "baker", workers: "bakers" },
  lineWord: "Baking",
  stages: [
    { label: "Order taken", clientLabel: "Order received", phase: "RECEIVED" },
    { label: "Design agreed", clientLabel: "Waiting for your approval", phase: "AWAITING_APPROVAL" },
    { label: "Baking", clientLabel: "In the oven", phase: "IN_REPAIR" },
    { label: "Decorating", clientLabel: "Being decorated", phase: "IN_REPAIR" },
    { label: "Ready", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
    { label: "Collected", clientLabel: "Collected", phase: "COMPLETED" },
  ],
  intakeFields: [
    { label: "Cake", type: "text", required: true },
    { label: "Flavour", type: "text" },
    { label: "Event date", type: "date" },
  ],
  messages: { booked: "We have your {item} order.", ready: "Your {item} is ready to collect." },
};

function fakeAskDuukar(answer: unknown) {
  const calls: unknown[] = [];
  const client = {
    messages: {
      create: async (req: unknown) => {
        calls.push(req);
        return { content: [{ type: "tool_use", id: "t1", name: "trade_words", input: answer }] };
      },
    },
  };
  return { client: client as never, calls };
}

describe("cleaning a draft", () => {
  it("makes names plain and matches similar ones", () => {
    expect(nt.plainTradeName("Bakeries & Cakes")).toBe("bakery cake");
    expect(nt.sameTrade("Bakery", { slug: "bakery cake", synonyms: [] })).toBe(true);
    expect(nt.sameTrade("car wash", { slug: "bakery", synonyms: [] })).toBe(false);
    expect(nt.sameTrade("car repair", { slug: "car wash", synonyms: [] })).toBe(false);
    expect(nt.listedTradeNamed("Garage")).toBe("garage");
    expect(nt.listedTradeNamed("tailor")).toBe("tailoring");
    expect(nt.listedTradeNamed("bakery")).toBeNull();
  });

  it("keeps a good draft and replaces anything unsafe with the base trade's", () => {
    const good = nt.cleanDraft("Bakery", BAKERY);
    expect(good.words.baseKey).toBe("printing");
    expect(good.words.words.item).toBe("cake");
    expect(good.stages.map((s) => s.phase)).toEqual(["RECEIVED", "AWAITING_APPROVAL", "IN_REPAIR", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"]);
    expect(good.intakeFields[0]).toMatchObject({ label: "Cake", required: true });

    const bad = nt.cleanDraft("Bakery", {
      ...BAKERY,
      baseKey: "no-such-trade",
      words: { item: "visit www.cakes.com", items: "cakes", worker: "baker", workers: "bakers" },
      stages: [{ label: "Baking", clientLabel: "Baking", phase: "IN_REPAIR" }, { label: "Done", clientLabel: "Done", phase: "COMPLETED" }],
      messages: { booked: "Pay 0772000000 now", ready: "Ready" },
    });
    expect(bad.words.baseKey).toBe("custom");
    expect(bad.words.words.item).toBe("item");
    expect(bad.stages[0].phase).toBe("RECEIVED");
    expect(bad.words.messages.booked).toBe("We have your {item}.");
    expect(bad.words.messages.ready).toBe("Ready");
  });

  it("takes the business's own edits only when they are words", () => {
    const words = nt.cleanDraft("Bakery", BAKERY).words;
    const form = { item: "cake", items: "cakes", worker: "baker", workers: "bakers", lineWord: "Baking", booked: "Got your {item}.", ready: "Your {item} is ready." };
    expect(nt.tradeWordsFromForm(words, form)?.messages.booked).toBe("Got your {item}.");
    expect(nt.tradeWordsFromForm(words, { ...form, item: "" })).toBeNull();
    expect(nt.tradeWordsFromForm(words, { ...form, booked: "Call https://x.y" })).toBeNull();
  });
});

describe("a trade typed at sign up", () => {
  it("is drafted once, saved hidden and reused for a similar name", async () => {
    const offered = ["repair", "garage", "printing", "custom"];
    await prisma.organization.updateMany({ where: { tradeProfile: { slug: "bakery" } }, data: { tradeProfileId: null } });
    await prisma.tradeProfile.deleteMany({ where: { slug: { in: ["bakery", "bakery cake"] } } });
    const ask = fakeAskDuukar(BAKERY);
    const first = await resolveTypedTrade("Bakery", offered, ask.client);
    expect(first?.kind).toBe("profile");
    expect(ask.calls).toHaveLength(1);
    const again = await resolveTypedTrade("Bakeries and cakes", offered, ask.client);
    expect(again).toEqual(first);
    expect(ask.calls).toHaveLength(1);

    const saved = (await listNewTrades()).find((t) => t.name === "Bakery")!;
    expect(saved.status).toBe("HIDDEN");
    expect(saved.draftedBy).toBe("ai");
    expect(saved.synonyms).toContain("bakery cake");
    expect((await publicNewTrades()).some((p) => p.name === "Bakery")).toBe(false);
    await setNewTradeStatus(saved.id, "PUBLIC");
    expect((await publicNewTrades()).some((p) => p.name === "Bakery")).toBe(true);
    await setNewTradeStatus(saved.id, "HIDDEN");

    // A listed trade's plain name goes to that trade, with no drafting.
    expect(await resolveTypedTrade("garage", offered, ask.client)).toEqual({ kind: "listed", key: "garage" });
    expect(ask.calls).toHaveLength(1);
  }, 60_000);

  it("falls back to the closest listed trade's words when Ask Duukar cannot answer", async () => {
    await prisma.tradeProfile.deleteMany({ where: { slug: "car wash" } });
    const broken = { messages: { create: async () => { throw new Error("offline"); } } } as never;
    const choice = await resolveTypedTrade("Car wash", ["custom"], broken);
    expect(choice?.kind).toBe("profile");
    const saved = (await listNewTrades()).find((t) => t.name === "Car wash")!;
    expect(saved.draftedBy).toBe("base");
    expect(saved.stages?.length).toBeGreaterThan(1);
  }, 60_000);

  it("runs a business's jobs in its own words, from booking to the last payment", async () => {
    const orgId = `org_new_trade_bakery_${RUN}`;
    await asAdminOf(orgId, "custom");
    const profile = await prisma.tradeProfile.findUniqueOrThrow({ where: { slug: "bakery" }, select: { id: true } });
    await prisma.orgJobStage.deleteMany({ where: { orgId } });
    expect(await prisma.$transaction((tx) => giveNewTrade(tx, orgId, profile.id))).toBe(true);

    const trade = await loadOrgTrade(orgId);
    expect(trade.template.name).toBe("Bakery");
    expect(trade.template.words.worker).toBe("baker");
    expect(trade.stages?.map((s) => s.label)).toEqual(BAKERY.stages.map((s) => s.label));
    expect(trade.template.intakeFields?.[0].label).toBe("Cake");

    const fd = new FormData();
    fd.set("fullName", "New Trade Client");
    fd.set("phone", `+2567${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`);
    fd.set("devicesJson", JSON.stringify([{ deviceType: "OTHER", brand: "Cake", model: "Wedding cake", issueDescription: "Three tiers", details: { cake: "Wedding cake", flavour: "Vanilla" } }]));
    const res = await createJobAction({ error: null }, fd);
    expect(res.error ?? "(no error)").toBe("(no error)");
    const jobId = res.created![0];
    expect((await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true } })).stageKey).toBe(trade.stages![0].key);

    await save(jobId, { clientBill: String(BILL) });
    await pay(jobId, DEPOSIT, "DEPOSIT");
    for (const stage of trade.stages!.slice(1)) await save(jobId, { nextStage: stage.key });
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { jobId }, select: { totalAmount: true, lines: { select: { description: true } } } });
    expect(Number(invoice.totalAmount)).toBe(BILL);
    expect(invoice.lines.at(-1)!.description.startsWith("Baking")).toBe(true);
    await pay(jobId, BILL - DEPOSIT, "BALANCE");

    const toClient = sent.filter((m) => m.jobId === jobId).map((m) => m.body.toLowerCase());
    expect(toClient.length).toBeGreaterThan(0);
    for (const body of toClient) expect(body).not.toMatch(/\bdevice|\brepair/);
  }, 60_000);
});
