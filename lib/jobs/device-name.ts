/**
 * A device's name as printed on a customer's documents.
 *
 * The model is often typed with the brand already in it ("HP" and "HP ENVY
 * X360"), and joining the two printed "HP HP ENVY X360". Words the two share
 * where they meet are said once, whatever the capitals.
 */
export function printedDeviceName(brand?: string | null, model?: string | null): string {
  const tidy = (value?: string | null) => (value ?? "").replace(/\s+/g, " ").trim();
  const b = tidy(brand);
  const m = tidy(model);
  if (!b || !m) return b || m;
  const rest = m.slice(b.length);
  const repeated = m.slice(0, b.length).toLowerCase() === b.toLowerCase() && !/^\p{L}/u.test(rest);
  if (repeated) return m;

  // "Lenovo ThinkPad" and "ThinkPad T480": the words they share are said once.
  const bWords = b.split(" ");
  const mWords = m.split(" ");
  for (let n = Math.min(bWords.length, mWords.length); n > 0; n--) {
    const shared = mWords.slice(0, n).join(" ");
    if (/\p{L}/u.test(shared) && bWords.slice(-n).join(" ").toLowerCase() === shared.toLowerCase()) {
      return [...bWords, ...mWords.slice(n)].join(" ");
    }
  }
  return `${b} ${m}`;
}
