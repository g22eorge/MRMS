/** Sizes and colours of one product, as typed and as named (ADR-015). Client safe. */

/** Most combinations one save may add. */
export const MAX_NEW_VARIANTS = 60;

const tidy = (value: string) => value.trim().replace(/\s+/g, " ").slice(0, 40);

/** "S, M, m, L" is S, M and L. */
export function parseOptionValues(raw: string): string[] {
  const seen = new Map<string, string>();
  for (const part of raw.split(/[,\n;]/)) {
    const value = tidy(part);
    if (value && !seen.has(value.toLowerCase())) seen.set(value.toLowerCase(), value);
  }
  return [...seen.values()];
}

/** Every combination, in the order typed. A list left empty makes none. */
export function variantCombinations(lists: string[][]): string[][] {
  if (!lists.length) return [];
  return lists.reduce<string[][]>((made, values) => made.flatMap((combo) => values.map((value) => [...combo, value])), [[]]);
}

/** "M / Blue": its place in the group. */
export const variantLabelOf = (values: string[]) => values.join(" / ");

/** "T-shirt, M, Blue": what it is called everywhere an item is named. */
export const variantName = (product: string, values: string[]) => [product, ...values].join(", ");

/** The values already used, one list per option, from the labels of the group. */
export function usedOptionValues(labels: Array<string | null>, options: number): string[][] {
  const lists = Array.from({ length: options }, () => [] as string[]);
  for (const label of labels) {
    (label ?? "").split(" / ").forEach((value, i) => {
      if (value && lists[i] && !lists[i].includes(value)) lists[i].push(value);
    });
  }
  return lists;
}
