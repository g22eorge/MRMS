/**
 * Small text rules every printed document shares. No react-pdf and no
 * database, so routes, generators and templates can all use them.
 */

import { isShippedDefaultTerms } from "@/lib/quote-terms";

/** Repeated spaces collapsed, line by line. "Cable  USB" prints as "Cable USB". */
export function tidyText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .trim();
}

/** A stored code as words: MOBILE_MONEY prints "Mobile money", not capitals. */
export function methodWords(value: string | null | undefined): string {
  if (!value) return "";
  const words = value.replaceAll("_", " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A token this long cannot be relied on to fit a narrow column whole. */
const LONG_TOKEN = 24;

/**
 * Where an overlong reference may wrap: after its separators.
 *
 * The layout engine only breaks a line at a space, so a token longer than its
 * column (two document numbers joined together, a bank transaction id) was cut
 * wherever the line ran out. This returns the text in pieces, with a break
 * allowed between one piece and the next. An ordinary document number
 * (EIS/INV/2026/11/0002) is short enough to move to the next line whole and
 * comes back as one piece, so it is never split.
 */
export function breakParts(value: string | null | undefined): string[] {
  if (!value) return [];
  const parts: string[] = [];
  let current = "";
  for (const token of value.split(/( +|\n)/)) {
    if (token.length < LONG_TOKEN || !/[/\\_\-.:]/.test(token)) {
      current += token;
      continue;
    }
    const pieces = token.split(/(?<=[/\\_\-.:])(?=[^/\\_\-.:])/);
    pieces.forEach((piece, i) => {
      current += piece;
      if (i < pieces.length - 1) {
        parts.push(current);
        current = "";
      }
    });
  }
  if (current) parts.push(current);
  return parts;
}

/** "Page 2 of 3", and nothing at all on a one-page document. */
export function pageOfPages(pageNumber: number, totalPages: number): string {
  return totalPages > 1 ? `Page ${pageNumber} of ${totalPages}` : "";
}

/** Printed when the business has written no collection terms of its own. */
const DEFAULT_COLLECTION_TERMS = [
  "Bring this card when you collect the device.",
  "Devices not collected after notice may attract storage fees.",
];

/**
 * The business's own terms about collecting a device, when it wrote any:
 * the lines of its terms that speak of collection or storage. Otherwise the
 * short default above.
 */
export function collectionTerms(
  brandingTerms: string | null | undefined,
  /** A business in another trade (lib/trades): its item, or null when its jobs carry none. */
  trade?: { item: string; items: string } | null,
): string[] {
  if (trade === null) return [];
  if (isShippedDefaultTerms(brandingTerms)) {
    if (!trade) return DEFAULT_COLLECTION_TERMS;
    const items = trade.items.charAt(0).toUpperCase() + trade.items.slice(1);
    return [`Bring this card when you collect your ${trade.item}.`, `${items} not collected after notice may attract storage fees.`];
  }
  const own = (brandingTerms ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => /collect|pick ?up|storage|unclaimed|abandon/i.test(line))
    .slice(0, 3);
  return own.length > 0 ? own : DEFAULT_COLLECTION_TERMS;
}
