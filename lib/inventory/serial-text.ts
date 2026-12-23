/** How serial numbers are written down. Client safe. */
export const SERIAL_MAX_LENGTH = 64;

/** One serial as it is kept: no outer spaces, single inner ones, capitals. */
export function cleanSerial(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase().slice(0, SERIAL_MAX_LENGTH);
}

/** Serials typed or scanned into one box, one per line or split by commas. Repeats are dropped. */
export function parseSerials(text: string | null | undefined): string[] {
  return [...new Set(String(text ?? "").split(/[\n\r,;\t]+/).map(cleanSerial).filter(Boolean))];
}
