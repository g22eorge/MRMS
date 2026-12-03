/**
 * How much stock reversing a goods-received note takes out, per line, in base
 * units.
 *
 * A note's quantities are in purchase units (a box of 12). The stock ledger
 * recorded what the receipt actually put in, in base units. The reversal takes
 * out what was recorded: the part's pack size today may not be the pack size
 * the goods were received at.
 */
export type GrnLine = { partId: string | null; quantity: number };

export function baseQuantitiesToReverse(
  lines: GrnLine[],
  /** Base units the receipt put in, per part, from the ledger. A part missing here predates the ledger recording its source. */
  recordedBase: Map<string, number>,
  /** Today's pack size, used only for a part with no ledger record. */
  packSizeOf: (partId: string) => number,
): number[] {
  const done = new Set<string>();
  return lines.map((line) => {
    if (!line.partId || line.quantity <= 0) return 0;
    if (recordedBase.has(line.partId)) {
      // The ledger total covers every line of this part: reverse it once.
      if (done.has(line.partId)) return 0;
      done.add(line.partId);
      return recordedBase.get(line.partId) ?? 0;
    }
    const pack = packSizeOf(line.partId);
    return line.quantity * (pack > 0 ? pack : 1);
  });
}
