/**
 * A business's trade and its stage list, read from the database.
 *
 * The stage list is the business's own (OrgJobStage rows) when it has edited
 * its stages, and its trade template's otherwise. Repair has no stage list: its
 * jobs walk the job statuses themselves (stages is null).
 *
 * Server only.
 */
import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { tradeTemplate, type StagePhase, type TradeStage, type TradeTemplate } from "./templates";
import { staffStatusWords } from "./status-words";
import { clientStatusLabel, clientWordsFor } from "./client-words";
import { tradeWorkspace } from "./workspace";
import { readIntakeFields } from "./intake-edit";
import { readTradeWords, type TradeWordsOverlay } from "./new-trade";
import { readChecklist } from "./stage-tools";

export type OrgTrade = {
  template: TradeTemplate;
  /** Null for repair. */
  stages: readonly TradeStage[] | null;
  /** Whether the stages are the business's own edit rather than the template's. */
  ownStages: boolean;
  /** A trade typed at sign up (lib/trades/new-trade): its own words; null otherwise. */
  ownWords?: TradeWordsOverlay | null;
};

/** Turns stored stage rows into stages, in their order. */
export function stagesFromRows(
  rows: ReadonlyArray<{
    key: string;
    label: string;
    clientLabel: string;
    phase: string;
    position: number;
    /** Null or absent: the trade's own checklist and approval for the stage. */
    checklist?: unknown;
    clientApproves?: boolean | null;
  }>,
): TradeStage[] {
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((r) => {
      const checklist = readChecklist(r.checklist);
      return {
        key: r.key,
        label: r.label,
        clientLabel: r.clientLabel,
        phase: r.phase as StagePhase,
        ...(checklist ? { checklist } : {}),
        ...(typeof r.clientApproves === "boolean" ? { clientApproves: r.clientApproves } : {}),
      };
    });
}

/** The trade and stages for a business, given its stored trade key and stage rows. */
export function resolveOrgTrade(
  tradeKey: string | null | undefined,
  rows: Parameters<typeof stagesFromRows>[0],
  /** A custom trade's own intake questions (lib/trades/intake-edit), as saved. */
  ownIntake?: unknown,
  /** A trade typed at sign up: its own words (lib/trades/new-trade), as saved. */
  savedWords?: unknown,
): OrgTrade {
  const base = tradeTemplate(tradeKey);
  const intake = base.custom ? readIntakeFields(ownIntake) : null;
  // Its own name and words over "Something else"; never over a listed trade.
  const ownWords = base.custom ? readTradeWords(savedWords) : null;
  const template = {
    ...base,
    ...(intake ? { intakeFields: intake } : {}),
    ...(ownWords ? { name: ownWords.name, words: ownWords.words } : {}),
  };
  if (template.stages === null) return { template, stages: null, ownStages: false, ownWords };
  if (rows.length > 0) return { template, stages: stagesFromRows(rows), ownStages: true, ownWords };
  return { template, stages: template.stages, ownStages: false, ownWords };
}

/**
 * Read once per request: a page asks for the trade from its layout, its menu,
 * its words and its body, and each would otherwise be its own database read.
 */
export const loadOrgTrade = cache(async function loadOrgTrade(orgId: string): Promise<OrgTrade> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      tradeKey: true,
      intakeFields: true,
      tradeWords: true,
      jobStages: { select: { key: true, label: true, clientLabel: true, phase: true, position: true, checklist: true, clientApproves: true } },
    },
  });
  return resolveOrgTrade(org?.tradeKey, org?.jobStages ?? [], org?.intakeFields, org?.tradeWords);
});

/** The stage a new job starts in, or null for repair, whose jobs need none. */
export async function firstStageKeyFor(orgId: string): Promise<string | null> {
  return (await loadOrgTrade(orgId)).stages?.[0]?.key ?? null;
}

/**
 * Staff status words in the business's trade (lib/trades/status-words),
 * for screens that only show a status. Repair words when the business is
 * unknown or its row cannot be read.
 */
export async function loadStatusWords(orgId: string | null | undefined): Promise<ReturnType<typeof staffStatusWords>> {
  if (!orgId) return staffStatusWords();
  const org = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { tradeKey: true } })
    .catch(() => null);
  return staffStatusWords(org?.tradeKey);
}

/** A job's client words and status label, read from the database. */
export async function loadJobClientView(orgId: string, jobId: string, status: string) {
  // Best effort: a message is never held back for want of the trade's words.
  const [trade, job] = await Promise.all([
    loadOrgTrade(orgId).catch(() => resolveOrgTrade(null, [])),
    (async () => prisma.job.findFirst({ where: { id: jobId, orgId }, select: { stageKey: true } }))().catch(() => null),
  ]);
  return {
    /** The trade's own message lines (lib/trades/workspace); null for repair. */
    lines: trade.ownWords?.messages ?? tradeWorkspace(trade.template.key)?.messages ?? null,
    words: clientWordsFor(trade.template),
    statusLabel: clientStatusLabel(trade.stages, { status, stageKey: job?.stageKey ?? null }),
  };
}

/**
 * What the business's documents call a job's work (lib/trades): repair keeps
 * "Repair quote", "Repair job" and "Repair handover"; another trade says
 * "Quote", "Job" and "Handover", and its terms speak of the work in general.
 */
export async function loadDocTrade(orgId: string): Promise<{
  repair: boolean;
  quote: string;
  job: string;
  handover: string;
  terms: { warranty: boolean; collects: boolean } | null;
}> {
  const trade = await loadOrgTrade(orgId).catch(() => resolveOrgTrade(null, []));
  const repair = trade.template.stages === null;
  return repair
    ? { repair, quote: "Repair quote", job: "Repair job", handover: "Repair handover", terms: null }
    : { repair, quote: "Quote", job: "Job", handover: "Handover", terms: { warranty: trade.template.warranty, collects: clientCollects(trade.template) } };
}

/**
 * Whether the client comes to collect finished work: repair does, and a trade
 * whose ready stage tells the client it is ready for collection. A business
 * that delivers or installs prints no collection or storage terms.
 */
export function clientCollects(template: Pick<TradeTemplate, "stages" | "hasItem">): boolean {
  if (!template.stages) return true;
  if (!template.hasItem) return false;
  const ready = template.stages.find((s) => s.phase === "READY_FOR_PICKUP");
  return Boolean(ready && /collect|pick ?up/i.test(ready.clientLabel));
}

/**
 * What the client portal calls the business's jobs: "repairs" for repair,
 * "jobs" for every other trade. Capitalised forms for headings and menus.
 */
export async function loadPortalWords(orgId: string): Promise<{ work: string; works: string; Works: string; item: string }> {
  const trade = await loadOrgTrade(orgId).catch(() => resolveOrgTrade(null, []));
  const { work, item } = clientWordsFor(trade.template);
  const works = `${work}s`;
  return { work, works, Works: works.charAt(0).toUpperCase() + works.slice(1), item };
}
