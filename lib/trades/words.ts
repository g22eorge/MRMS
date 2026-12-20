/**
 * A trade's own words on shared screens: the menu calls a tailor's team
 * Tailors and a garage's Mechanics. Repair keeps every word it had.
 *
 * Pure and client safe.
 */
import { DEFAULT_TRADE_KEY, tradeTemplate } from "./templates";

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** The menu label for a route, in the trade's words. */
export function tradeNavLabel(href: string, label: string, tradeKey?: string | null): string {
  if (!tradeKey || tradeKey === DEFAULT_TRADE_KEY) return label;
  const words = tradeTemplate(tradeKey).words;
  if (href === "/technicians") return capitalise(words.workers);
  return label;
}

/** A trade's words, plain and capitalised, for headings and labels. */
export function tradeWordsFor(tradeKey?: string | null) {
  const words = tradeTemplate(tradeKey ?? DEFAULT_TRADE_KEY).words;
  return {
    ...words,
    Item: capitalise(words.item),
    Items: capitalise(words.items),
    Worker: capitalise(words.worker),
    Workers: capitalise(words.workers),
  };
}
