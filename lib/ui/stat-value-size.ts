/**
 * Text size for the big figure on a StatCards tile. A tile in a five-across
 * band is about 150px wide inside, which holds ten characters at full size, so
 * a longer figure steps down a size instead of being cut off with "…".
 * Bands of four or fewer are wide enough for any money figure the app prints.
 */
export function statValueSize(value: unknown, columns: number): string {
  const length = typeof value === "string" || typeof value === "number" ? String(value).length : 0;
  if (columns >= 5 && length >= 12) return "text-[1.125rem]";
  if (columns >= 5 && length >= 10) return "text-[1.375rem]";
  return "text-[1.625rem]";
}
