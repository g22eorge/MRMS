/**
 * A document number as screens show it: without the business code in front.
 * The stored number, PDFs and messages keep the whole number.
 *
 *   EIS-INV-2612-0036     -> INV-2612-0036     (compact, from 2026-12)
 *   EIS/INV/2026/12/0036  -> INV/2026/12/0036  (older numbers)
 *
 * Anything else comes back as it is.
 */
const COMPACT = /^.+-([A-Z]{2,5}-\d{4}-\d{3,})$/;
const SLASHED = /^[^/]+\/([A-Z]{2,5}\/\d{4}\/(?:\d{2}\/)?\d{3,})$/;

export function docNo(number: string): string;
export function docNo(number: string | null | undefined): string | null | undefined;
export function docNo(number: string | null | undefined) {
  if (!number) return number;
  const value = number.trim();
  return COMPACT.exec(value)?.[1] ?? SLASHED.exec(value)?.[1] ?? number;
}
