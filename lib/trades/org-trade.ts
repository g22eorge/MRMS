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

export type OrgTrade = {
  template: TradeTemplate;
  /** Null for repair. */
  stages: readonly TradeStage[] | null;
  /** Whether the stages are the business's own edit rather than the template's. */
  ownStages: boolean;
};

/** Turns stored stage rows into stages, in their order. */
export function stagesFromRows(
  rows: ReadonlyArray<{ key: string; label: string; clientLabel: string; phase: string; position: number }>,
): TradeStage[] {
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((r) => ({ key: r.key, label: r.label, clientLabel: r.clientLabel, phase: r.phase as StagePhase }));
}

/** The trade and stages for a business, given its stored trade key and stage rows. */
export function resolveOrgTrade(
  tradeKey: string | null | undefined,
  rows: Parameters<typeof stagesFromRows>[0],
  /** A custom trade's own intake questions (lib/trades/intake-edit), as saved. */
  ownIntake?: unknown,
): OrgTrade {
  const base = tradeTemplate(tradeKey);
  const intake = base.custom ? readIntakeFields(ownIntake) : null;
  const template = intake ? { ...base, intakeFields: intake } : base;
  if (template.stages === null) return { template, stages: null, ownStages: false };
  if (rows.length > 0) return { template, stages: stagesFromRows(rows), ownStages: true };
  return { template, stages: template.stages, ownStages: false };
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
      jobStages: { select: { key: true, label: true, clientLabel: true, phase: true, position: true } },
    },
  });
  return resolveOrgTrade(org?.tradeKey, org?.jobStages ?? [], org?.intakeFields);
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
    lines: tradeWorkspace(trade.template.key)?.messages ?? null,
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
  terms: { warranty: boolean } | null;
}> {
  const trade = await loadOrgTrade(orgId).catch(() => resolveOrgTrade(null, []));
  const repair = trade.template.stages === null;
  return repair
    ? { repair, quote: "Repair quote", job: "Repair job", handover: "Repair handover", terms: null }
    : { repair, quote: "Quote", job: "Job", handover: "Handover", terms: { warranty: trade.template.warranty } };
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
