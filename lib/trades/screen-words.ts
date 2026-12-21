/**
 * The words a screen uses for a business's work, in its trade (trade
 * workspaces): a repair shop's "repair", "device" and "technician"; a garage's
 * "job", "vehicle" and "mechanic"; a trade typed at sign up, the words Ask
 * Duukar drafted and the business may have changed (lib/trades/new-trade).
 *
 * Read once per request through loadOrgTrade. Server only for the loader; the
 * shape is plain data, so client components take it as a prop.
 */
import { loadOrgTrade, resolveOrgTrade } from "./org-trade";
import type { TradeTemplate } from "./templates";

export type ScreenWords = {
  /** False for repair, which keeps its own words everywhere. */
  staged: boolean;
  item: string; Item: string; items: string; Items: string;
  worker: string; Worker: string; workers: string; Workers: string;
  /** "repair" for repair, "job" for every other trade. */
  work: string; Work: string; works: string; Works: string;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function screenWordsFor(template: Pick<TradeTemplate, "words" | "stages">): ScreenWords {
  const staged = template.stages !== null;
  const w = template.words;
  const work = staged ? "job" : "repair";
  return {
    staged,
    item: w.item, Item: cap(w.item), items: w.items, Items: cap(w.items),
    worker: w.worker, Worker: cap(w.worker), workers: w.workers, Workers: cap(w.workers),
    work, Work: cap(work), works: `${work}s`, Works: cap(`${work}s`),
  };
}

/** The business's screen words; repair's when it has no trade or cannot be read. */
export async function loadScreenWords(orgId: string | null | undefined): Promise<ScreenWords> {
  const trade = orgId ? await loadOrgTrade(orgId).catch(() => resolveOrgTrade(null, [])) : resolveOrgTrade(null, []);
  return screenWordsFor(trade.template);
}
