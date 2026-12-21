import { describe, expect, it, mock } from "bun:test";

/**
 * A new trade's shared words learn from the businesses using it
 * (lib/trades/trade-learning): one business's change stays its own, two
 * agreeing businesses change the shared words for the next sign up, a public
 * trade's change waits for review, and nothing private travels.
 */

mock.module("server-only", () => ({}));

const { suggestionsFrom, applySuggestion, describeSuggestion, LEARN_AFTER } = await import("@/lib/trades/trade-learning");
const { draftFromBase } = await import("@/lib/trades/new-trade");

const shared = draftFromBase("Photography", "printing");

describe("suggestions from a business's settings", () => {
  it("finds renamed and added stages, questions and words, and never removals", () => {
    const stages = shared.stages
      .filter((s) => s.key !== "finishing")
      .map((s) => (s.key === "design" ? { ...s, label: "Shoot" } : s));
    stages.splice(stages.length - 1, 0, { key: "editing", label: "Editing", clientLabel: "Being edited", phase: "IN_REPAIR" });
    const intakeFields = [{ ...shared.intakeFields[0], key: "sessionType", label: "Session type" }, ...shared.intakeFields.slice(1), { key: "venue", label: "Venue", type: "text" as const }];
    const out = suggestionsFrom(shared, {
      words: { ...shared.words, words: { ...shared.words.words, item: "shoot" }, messages: { booked: "We have booked your {item}.", ready: shared.words.messages.ready } },
      stages,
      intakeFields,
    });
    const fields = out.map((s) => s.field);
    expect(fields).toContain("words.item");
    expect(fields).toContain("words.booked");
    expect(fields).toContain("stage.label:design");
    expect(fields).toContain("stage.add");
    expect(fields).toContain(`intake.label:${shared.intakeFields[0].key}`);
    expect(fields).toContain("intake.add");
    expect(fields.some((f) => f.includes("finishing"))).toBe(false);
  });

  it("leaves out anything with a phone number, a link or an address", () => {
    const out = suggestionsFrom(shared, {
      words: { ...shared.words, messages: { booked: "Call 0772006344 for your {item}.", ready: "See www.example.com" } },
      stages: shared.stages.map((s, i) => (i === 1 ? { ...s, label: "Email me@x.com" } : s)),
      intakeFields: null,
    });
    expect(out).toEqual([]);
  });

  it("leaves out a phone number written with spaces or dashes", () => {
    const out = suggestionsFrom(shared, {
      words: { ...shared.words, messages: { booked: "Call 077 200 63 44 for your {item}.", ready: "Ring 077-200-634" } },
      stages: shared.stages,
      intakeFields: null,
    });
    expect(out).toEqual([]);
  });

  it("puts an added stage after the last stage of its group", () => {
    const next = applySuggestion(shared, { field: "stage.add", value: { label: "Editing", clientLabel: "Being edited", phase: "IN_REPAIR" } })!;
    const at = next.stages.findIndex((s) => s.label === "Editing");
    expect(next.stages[at + 1].phase).not.toBe("IN_REPAIR");
    expect(next.stages.at(-1)!.phase).toBe("COMPLETED");
    expect(describeSuggestion({ field: "stage.add", value: { label: "Editing" } }, shared)).toBe("Add stage “Editing”");
  });
});

describe("learning against the database", () => {
  it.skipIf(!process.env.DATABASE_URL)("two businesses change the shared words only after review", async () => {
    const { prisma } = await import("@/lib/prisma");
    const { giveNewTrade } = await import("@/lib/trades/new-trade-server");
    const { learnFromBusiness, decideLearning, sharedDraft } = await import("@/lib/trades/trade-learning-server");
    const run = Date.now().toString(36);
    const profile = await prisma.tradeProfile.create({
      data: { name: "Photography", slug: `photography ${run}`, baseKey: "printing", words: shared.words, stages: shared.stages, intakeFields: shared.intakeFields, draftedBy: "base" },
    });
    const orgs = [`org_learn_a_${run}`, `org_learn_b_${run}`, `org_learn_c_${run}`];
    for (const id of orgs) {
      await prisma.organization.create({ data: { id, name: id, slug: id.replace(/_/g, "-"), tradeKey: "custom" } });
      expect(await prisma.$transaction((tx) => giveNewTrade(tx, id, profile.id))).toBe(true);
    }
    const rename = async (orgId: string, key: string, label: string) => {
      await prisma.orgJobStage.update({ where: { orgId_key: { orgId, key } }, data: { label } });
      await learnFromBusiness(orgId);
    };

    // One business: its own change only.
    await rename(orgs[0], "design", "Shoot");
    let saved = sharedDraft((await prisma.tradeProfile.findUniqueOrThrow({ where: { id: profile.id } })))!;
    expect(saved.stages.find((s) => s.key === "design")!.label).not.toBe("Shoot");

    // A second business agrees: the change waits for review, even on a
    // hidden trade, and the shared words take it only once accepted.
    expect(LEARN_AFTER).toBe(2);
    await rename(orgs[1], "design", "shoot");
    saved = sharedDraft((await prisma.tradeProfile.findUniqueOrThrow({ where: { id: profile.id } })))!;
    expect(saved.stages.find((s) => s.key === "design")!.label).not.toBe("Shoot");
    const first = await prisma.tradeLearning.findFirstOrThrow({ where: { profileId: profile.id, field: "stage.label:design" } });
    expect(first.status).toBe("WAITING");
    expect((await decideLearning(first.id, true)).ok).toBe(true);
    saved = sharedDraft((await prisma.tradeProfile.findUniqueOrThrow({ where: { id: profile.id } })))!;
    expect(saved.stages.find((s) => s.key === "design")!.label).toBe("Shoot");
    // The businesses' own lists are their own.
    expect((await prisma.orgJobStage.findUniqueOrThrow({ where: { orgId_key: { orgId: orgs[2], key: "design" } } })).label).not.toBe("Shoot");

    // On a public trade, the change waits for review.
    await prisma.tradeProfile.update({ where: { id: profile.id }, data: { status: "PUBLIC" } });
    await rename(orgs[0], "printing", "Editing");
    await rename(orgs[2], "printing", "Editing");
    const waiting = await prisma.tradeLearning.findFirstOrThrow({ where: { profileId: profile.id, field: "stage.label:printing" } });
    expect(waiting.status).toBe("WAITING");
    saved = sharedDraft((await prisma.tradeProfile.findUniqueOrThrow({ where: { id: profile.id } })))!;
    expect(saved.stages.find((s) => s.key === "printing")!.label).not.toBe("Editing");
    expect((await decideLearning(waiting.id, true)).ok).toBe(true);
    saved = sharedDraft((await prisma.tradeProfile.findUniqueOrThrow({ where: { id: profile.id } })))!;
    expect(saved.stages.find((s) => s.key === "printing")!.label).toBe("Editing");
  }, 60_000);
});
