/**
 * The saved new trades (lib/trades/new-trade): giving one to a business at
 * sign up, the public list, and the platform console's review.
 *
 * Server only.
 */
import type { JobStatus, TradeProfileStatus } from "@prisma/client";

import { prisma, type TxClient } from "@/lib/prisma";
import { readIntakeFields } from "./intake-edit";
import { readTradeWords, type TradeWordsOverlay } from "./new-trade";
import { stageListProblems } from "./stage-rules";
import { tradeTemplate, type TradeStage } from "./templates";

/** A saved trade's stages read back, or null when they are unusable. */
export function readProfileStages(saved: unknown): TradeStage[] | null {
  if (!Array.isArray(saved)) return null;
  const stages = saved.map((s) => {
    const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    return { key: String(o.key ?? ""), label: String(o.label ?? ""), clientLabel: String(o.clientLabel ?? ""), phase: String(o.phase ?? "") } as TradeStage;
  });
  return stageListProblems(stages).length === 0 ? stages : null;
}

export type NewTradeRow = {
  id: string;
  name: string;
  baseKey: string;
  baseName: string;
  status: TradeProfileStatus;
  uses: number;
  draftedBy: string;
  synonyms: string[];
  createdAt: Date;
  words: TradeWordsOverlay | null;
  stages: TradeStage[] | null;
  questions: string[];
};

/** The new trades made public, for the sign up list. */
export async function publicNewTrades(): Promise<Array<{ id: string; name: string; baseKey: string; description: string }>> {
  const rows = await prisma.tradeProfile
    .findMany({ where: { status: "PUBLIC" }, orderBy: { name: "asc" }, select: { id: true, name: true, baseKey: true, stages: true } })
    .catch(() => []);
  return rows
    .filter((r) => readProfileStages(r.stages))
    .map((r) => ({
      id: r.id,
      name: r.name,
      baseKey: r.baseKey,
      description: `Stages: ${readProfileStages(r.stages)!.map((s) => s.label).join(", ")}.`,
    }));
}

/**
 * Give a business a saved new trade: "Something else" with the trade's words,
 * stages and intake questions as the business's own copy to edit.
 */
export async function giveNewTrade(tx: TxClient, orgId: string, profileId: string): Promise<boolean> {
  const profile = await tx.tradeProfile.findUnique({ where: { id: profileId } });
  const words = profile ? readTradeWords(profile.words) : null;
  const stages = profile ? readProfileStages(profile.stages) : null;
  if (!profile || !words || !stages) return false;
  const intake = readIntakeFields(profile.intakeFields);
  await tx.organization.update({
    where: { id: orgId },
    data: {
      tradeKey: "custom",
      tradeProfileId: profile.id,
      tradeWords: words,
      ...(intake ? { intakeFields: intake } : {}),
    },
  });
  await tx.orgJobStage.deleteMany({ where: { orgId } });
  await tx.orgJobStage.createMany({
    data: stages.map((s, position) => ({ orgId, key: s.key, label: s.label, clientLabel: s.clientLabel, phase: s.phase as JobStatus, position })),
  });
  await tx.tradeProfile.update({ where: { id: profile.id }, data: { uses: { increment: 1 } } });
  return true;
}

/** The listed trade a saved new trade starts from, for its modules. */
export async function newTradeBase(profileId: string): Promise<string | null> {
  const row = await prisma.tradeProfile.findUnique({ where: { id: profileId }, select: { baseKey: true } }).catch(() => null);
  return row?.baseKey ?? null;
}

/** Platform console: every saved new trade, newest first. */
export async function listNewTrades(): Promise<NewTradeRow[]> {
  const rows = await prisma.tradeProfile.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 200 });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    baseKey: r.baseKey,
    baseName: tradeTemplate(r.baseKey).name,
    status: r.status,
    uses: r.uses,
    draftedBy: r.draftedBy,
    synonyms: r.synonyms,
    createdAt: r.createdAt,
    words: readTradeWords(r.words),
    stages: readProfileStages(r.stages),
    questions: (readIntakeFields(r.intakeFields) ?? []).map((f) => f.label),
  }));
}

/** Platform console: put a new trade on the public list, or take it off. */
export async function setNewTradeStatus(profileId: string, status: TradeProfileStatus): Promise<void> {
  await prisma.tradeProfile.update({ where: { id: profileId }, data: { status, reviewedAt: new Date() } });
}
