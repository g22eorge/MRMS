import type { ItemCondition, PriceSource } from "@prisma/client";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long a supplier price can be quoted from without asking again. Phone and
 * laptop prices passed on by WhatsApp or a call move weekly; a distributor's
 * price list holds for about a month.
 */
export function daysPriceHolds(source: PriceSource | null | undefined): number {
  return source === "WHATSAPP" || source === "PHONE" ? 7 : 30;
}

export function priceAgeDays(validFrom: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - validFrom.getTime()) / DAY_MS));
}

/** True while the price is young enough to quote without checking with the supplier. */
export function isPriceFresh(price: { validFrom: Date; source: PriceSource | null }, now: Date = new Date()): boolean {
  return priceAgeDays(price.validFrom, now) <= daysPriceHolds(price.source);
}

export const CONDITION_LABELS: Record<ItemCondition, string> = {
  NEW: "New",
  REFURBISHED: "Refurbished",
  UK_USED: "UK used",
  USED: "Used",
};

export const SOURCE_LABELS: Record<PriceSource, string> = {
  PRICE_LIST: "Price list",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  PHONE: "Phone call",
  OTHER: "Other",
};

const CONDITIONS = Object.keys(CONDITION_LABELS) as ItemCondition[];
const SOURCES = Object.keys(SOURCE_LABELS) as PriceSource[];

/** Reads a condition from a form or a tool call; anything unknown is no condition. */
export function parseCondition(value: unknown): ItemCondition | null {
  const text = String(value ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (text === "EX_UK" || text === "UK") return "UK_USED";
  if (text === "REFURB") return "REFURBISHED";
  if (text === "BRAND_NEW") return "NEW";
  return CONDITIONS.includes(text as ItemCondition) ? (text as ItemCondition) : null;
}

export function parseSource(value: unknown): PriceSource | null {
  const text = String(value ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (text === "LIST" || text === "PRICELIST") return "PRICE_LIST";
  if (text === "CALL") return "PHONE";
  return SOURCES.includes(text as PriceSource) ? (text as PriceSource) : null;
}
