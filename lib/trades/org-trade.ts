/**
 * A business's trade and its stage list, read from the database.
 *
 * The stage list is the business's own (OrgJobStage rows) when it has edited
 * its stages, and its trade template's otherwise. Repair has no stage list: its
 * jobs walk the job statuses themselves (stages is null).
 *
 * Server only.
 */
import { prisma } from "@/lib/prisma";
import { tradeTemplate, type StagePhase, type TradeStage, type TradeTemplate } from "./templates";
import { staffStatusWords } from "./status-words";
import { clientStatusLabel, clientWordsFor } from "./client-words";
import { tradeWorkspace } from "./workspace";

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
): OrgTrade {
  const template = tradeTemplate(tradeKey);
  if (template.stages === null) return { template, stages: null, ownStages: false };
  if (rows.length > 0) return { template, stages: stagesFromRows(rows), ownStages: true };
  return { template, stages: template.stages, ownStages: false };
}

export async function loadOrgTrade(orgId: string): Promise<OrgTrade> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      tradeKey: true,
      jobStages: { select: { key: true, label: true, clientLabel: true, phase: true, position: true } },
    },
  });
  return resolveOrgTrade(org?.tradeKey, org?.jobStages ?? []);
}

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
