import Link from "next/link";
import type { Role } from "@prisma/client";

import { SEVERITY } from "@/components/insights/severity";
import { getAiSettings } from "@/lib/ai-governance";
import { buildBusinessDataPack } from "@/lib/ai/business-metrics";
import { findingsFor } from "@/lib/ai/findings";
import { hasAnyRecords } from "@/lib/ai/has-records";
import { whatsAppTrouble } from "@/lib/notifications/whatsapp-renewal";
import { keepBranchLink } from "@/lib/reports/branch-view";

const frame = "mb-5 flex min-h-[3.25rem] flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--dc-line)] bg-[var(--dc-panel)] px-4 py-3";

/** Holds the line's place while its figures load, so the page does not jump. */
export function AskDuukarLineLoading() {
  return <div className={frame} aria-hidden />;
}

type Props = {
  orgId: string;
  modules: Set<string>;
  branch: { branchId?: string };
  viewer: { role: Role; permissions?: string[] };
  /** The setup list above still offers "Ask Duukar a question": the opening line would say it twice. */
  askStepOpen?: boolean;
};

async function load({ orgId, modules, branch, viewer }: Props) {
  const settings = await getAiSettings(orgId);
  if (!settings.aiEnabled || !settings.insightsEnabled) return null;
  const started = await hasAnyRecords(orgId);
  if (!started) return { started, first: undefined };
  const [data, trouble] = await Promise.all([buildBusinessDataPack(orgId, new Date(), branch), whatsAppTrouble(orgId)]);
  const first = findingsFor({ ...data, whatsAppTrouble: trouble }, modules, viewer)[0];
  return { started, first };
}

/**
 * The one thing worth knowing today, at the top of the dashboard, with where
 * to act on it and a way into Ask Duukar. Without it people found the feature
 * by accident. The sentence is the first finding on the Ask Duukar page.
 */
export async function AskDuukarLine({ orgId, modules, branch, viewer, askStepOpen = false }: Props) {
  // One line must never take the dashboard down with it.
  const loaded = await load({ orgId, modules, branch, viewer }).catch((err) => {
    console.error("[dashboard] the Ask Duukar line could not be worked out:", err);
    return null;
  });
  if (!loaded) return null;
  const { started, first } = loaded;
  if (!started && askStepOpen) return null;
  const text = !started
    ? "Ask Duukar questions like “How much have I collected today?” and get the answer from your own records."
    : first?.text ?? "Nothing urgent in your figures right now.";

  const link = "text-[0.8125rem] font-semibold text-[var(--dc-ink)] underline underline-offset-2";
  return (
    <section aria-label="Worth knowing today" className={frame}>
      <p className="min-w-0 flex-1 basis-64 text-[0.875rem] text-[var(--dc-ink)]">
        {first ? <span className={`mr-2 inline-block h-2 w-2 rounded-full ${SEVERITY[first.severity].dot}`} aria-hidden /> : null}
        {first ? <span className="sr-only">{SEVERITY[first.severity].label}: </span> : null}
        {text}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {first?.href ? <Link href={keepBranchLink(first.href, branch)} className={link}>{first.linkLabel}</Link> : null}
        <Link href="/ai-insights" className={link}>{started ? "Ask Duukar" : "See how it works"}</Link>
      </div>
    </section>
  );
}
