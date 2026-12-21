/**
 * Keeping a new trade's shared words learning from the businesses on it
 * (lib/trades/trade-learning). Called after a business saves its own stages,
 * questions or words; never holds up the save.
 *
 * Server only.
 */
import { prisma } from "@/lib/prisma";
import { readIntakeFields } from "./intake-edit";
import { readTradeWords, type TradeDraft } from "./new-trade";
import { readProfileStages } from "./new-trade-server";
import { stagesFromRows } from "./org-trade";
import { LEARN_AFTER, applySuggestion, suggestionsFrom } from "./trade-learning";

/** A saved new trade's shared words, stages and questions, or null when unreadable. */
export function sharedDraft(profile: { words: unknown; stages: unknown; intakeFields: unknown }): TradeDraft | null {
  const words = readTradeWords(profile.words);
  const stages = readProfileStages(profile.stages);
  if (!words || !stages) return null;
  return { words, stages, intakeFields: readIntakeFields(profile.intakeFields) ?? [] };
}

/** Put one learned change into the shared words. False when it no longer fits. */
async function applyToProfile(profileId: string, change: { field: string; value: unknown }): Promise<boolean> {
  const profile = await prisma.tradeProfile.findUnique({ where: { id: profileId }, select: { words: true, stages: true, intakeFields: true } });
  const shared = profile ? sharedDraft(profile) : null;
  const next = shared ? applySuggestion(shared, change) : null;
  if (!next) return false;
  await prisma.tradeProfile.update({
    where: { id: profileId },
    data: { words: next.words, stages: next.stages, intakeFields: next.intakeFields },
  });
  return true;
}

/** Count the businesses behind one change and move it on when enough agree. */
async function recount(profileId: string, field: string, fingerprint: string, value: unknown, trade: { status: string }): Promise<void> {
  const orgCount = await prisma.tradeSuggestion.count({ where: { profileId, field, fingerprint } });
  const learning = await prisma.tradeLearning.upsert({
    where: { profileId_field_fingerprint: { profileId, field, fingerprint } },
    create: { profileId, field, fingerprint, value: value as never, orgCount },
    // The first business's spelling is kept: later ones only add their count.
    update: { orgCount },
  });
  if (learning.status === "GATHERING" && orgCount >= LEARN_AFTER) {
    if (trade.status === "PUBLIC") {
      // A trade offered to everyone changes only after review.
      await prisma.tradeLearning.update({ where: { id: learning.id }, data: { status: "WAITING" } });
    } else {
      const applied = await applyToProfile(profileId, { field, value: learning.value });
      await prisma.tradeLearning.update({ where: { id: learning.id }, data: applied ? { status: "APPLIED", decidedAt: new Date() } : { status: "DISMISSED", decidedAt: new Date() } });
    }
  } else if (learning.status === "WAITING" && orgCount < LEARN_AFTER) {
    await prisma.tradeLearning.update({ where: { id: learning.id }, data: { status: "GATHERING" } });
  }
}

/**
 * Read a business's own settings against its trade's shared words, keep its
 * suggestions, and let the shared words learn where enough businesses agree.
 */
export async function learnFromBusiness(orgId: string): Promise<void> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      tradeKey: true,
      tradeProfileId: true,
      tradeWords: true,
      intakeFields: true,
      jobStages: { select: { key: true, label: true, clientLabel: true, phase: true, position: true } },
    },
  });
  if (!org?.tradeProfileId || org.tradeKey !== "custom") return;
  const profileId = org.tradeProfileId;
  const profile = await prisma.tradeProfile.findUnique({ where: { id: profileId }, select: { status: true, words: true, stages: true, intakeFields: true } });
  const shared = profile ? sharedDraft(profile) : null;
  if (!profile || !shared) return;

  const now = suggestionsFrom(shared, {
    words: readTradeWords(org.tradeWords),
    stages: org.jobStages.length ? stagesFromRows(org.jobStages) : shared.stages,
    intakeFields: readIntakeFields(org.intakeFields),
  });
  const before = await prisma.tradeSuggestion.findMany({ where: { profileId, orgId }, select: { field: true, fingerprint: true } });

  await prisma.$transaction([
    prisma.tradeSuggestion.deleteMany({ where: { profileId, orgId } }),
    prisma.tradeSuggestion.createMany({
      data: now.map((s) => ({ profileId, orgId, field: s.field, fingerprint: s.fingerprint, value: s.value as never })),
      skipDuplicates: true,
    }),
  ]);

  const touched = new Map<string, { field: string; fingerprint: string; value: unknown }>();
  for (const s of before) touched.set(`${s.field}\u0000${s.fingerprint}`, { ...s, value: undefined });
  for (const s of now) touched.set(`${s.field}\u0000${s.fingerprint}`, s);
  for (const change of touched.values()) {
    let value = change.value;
    if (value === undefined) {
      // A change this business took back: recount it if it was ever counted.
      const known = await prisma.tradeLearning.findUnique({ where: { profileId_field_fingerprint: { profileId, field: change.field, fingerprint: change.fingerprint } } });
      if (!known) continue;
      value = known.value;
    }
    await recount(profileId, change.field, change.fingerprint, value, profile);
  }
}

/** Best effort after a save: learning never stops a business saving its own settings. */
export function learnQuietly(orgId: string): Promise<void> {
  return learnFromBusiness(orgId).catch((error) => {
    console.error("[trades] learning from a business's words failed", { orgId, error: error instanceof Error ? error.message : String(error) });
  });
}

export type WaitingChange = { id: string; field: string; value: unknown; orgCount: number };

/** Platform console: changes to public trades waiting for review, and how many each trade has learned. */
export async function learningsByTrade(): Promise<Map<string, { waiting: WaitingChange[]; applied: number }>> {
  const rows = await prisma.tradeLearning.findMany({
    where: { status: { in: ["WAITING", "APPLIED"] } },
    select: { id: true, profileId: true, field: true, value: true, orgCount: true, status: true },
    orderBy: { updatedAt: "desc" },
  });
  const out = new Map<string, { waiting: WaitingChange[]; applied: number }>();
  for (const r of rows) {
    const entry = out.get(r.profileId) ?? { waiting: [], applied: 0 };
    if (r.status === "WAITING") entry.waiting.push({ id: r.id, field: r.field, value: r.value, orgCount: r.orgCount });
    else entry.applied += 1;
    out.set(r.profileId, entry);
  }
  return out;
}

/** Platform console: take a waiting change into a public trade's shared words, or turn it down. */
export async function decideLearning(id: string, accept: boolean): Promise<{ ok: boolean; name?: string }> {
  const learning = await prisma.tradeLearning.findUnique({ where: { id }, include: { profile: { select: { name: true } } } });
  if (!learning || learning.status !== "WAITING") return { ok: false };
  const applied = accept ? await applyToProfile(learning.profileId, { field: learning.field, value: learning.value }) : false;
  await prisma.tradeLearning.update({
    where: { id },
    data: { status: accept && applied ? "APPLIED" : "DISMISSED", decidedAt: new Date() },
  });
  return { ok: !accept || applied, name: learning.profile.name };
}
