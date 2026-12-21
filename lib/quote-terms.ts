import { defaultBranding } from "@/lib/document-branding";

/**
 * Document terms that actually relate to the work.
 *
 * The business does two different things: it repairs devices and it sells
 * goods. The terms that shipped with the app only described the first, so a
 * customer buying equipment received a document promising that "repair work
 * begins only after approval is recorded" and warning about storage fees on
 * uncollected devices. None of it applied to what they had bought.
 *
 * Invoices and receipts are transactional, so they carry only the terms for
 * the work in hand. Quotations are different: every client gets one, which
 * makes them the one document that should show the full range. So a quotation
 * prints both sets under their own headings, with the section covering this
 * quote first. A client quoted for equipment learns we also repair, and the
 * headings keep it obvious which clauses bind them.
 *
 * Validity dates are not repeated here because every quotation template prints
 * "Valid until" in its own right.
 *
 * Whatever the owner writes in Settings always wins over all of this.
 */

export type DocumentWorkKind = "REPAIR" | "SALE" | "MIXED";

/** A heading line. The PDF templates bold any line ending in a colon. */
const GOODS_HEAD = "Goods:";
const REPAIRS_HEAD = "Repairs:";

const SALE_LINES = [
  "Prices are subject to stock availability at the time of order.",
  "Goods carry the manufacturer warranty only, where applicable.",
  "Payment is due in full before delivery unless otherwise agreed.",
];

const REPAIR_LINES = [
  "Repair work is carried out only after approval is recorded.",
  "Parts availability may affect the final timeline and cost.",
  "Pre-existing or hidden faults may affect the outcome.",
  "Uncollected devices may attract storage fees after notice.",
];

export const TERMS_REPAIR = REPAIR_LINES.join("\n");
export const TERMS_SALE = SALE_LINES.join("\n");

/**
 * For documents that can cover either line of business, and for the terms an
 * org starts out with. It names both trades instead of describing only one.
 */
export const TERMS_MIXED = [
  "We supply equipment and carry out repairs; only the terms relevant to this document apply.",
  "Goods are subject to stock availability and carry the manufacturer warranty only, where applicable.",
  "Repair work is carried out only after approval is recorded, and parts availability may affect the timeline.",
  "Pre-existing or hidden faults may affect the outcome of a repair.",
  "Uncollected devices may attract storage fees after notice.",
].join("\n");

/**
 * Every terms block this app has ever shipped as a starting value.
 *
 * An org whose stored terms still match one of these has not written its own,
 * so we are free to substitute the context-aware set. This has to be a list,
 * not a single string: when the shipped default changes, orgs created under
 * the older one are still un-customised and must keep being treated that way.
 */
const SHIPPED_DEFAULTS = [
  // The original repair-only block.
  "Quotation valid for 30 days from date issued.\nRepair work begins only after approval is recorded.\nParts availability may affect final timeline.\nHidden pre-existing faults may affect final outcome.\nUncollected devices may attract storage fees after notice.",
  TERMS_MIXED,
  // Whatever the current shipped default is, in case the two drift apart.
  defaultBranding.termsText,
].map((t) => t.trim());

/** Line breaks and spacing differ between copies of the same text. */
function sameWords(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const SHIPPED_DEFAULT_WORDS = SHIPPED_DEFAULTS.map(sameWords);

/**
 * True when the org is still on a value the app supplied, not one it wrote.
 *
 * Compared word for word, not character for character: Eagle Info's copy of
 * the original block is stored on one line, spaces where the line breaks were,
 * so an exact match missed it and the quotation wording ("Quotation valid for
 * 30 days…") printed on every invoice and receipt.
 */
export function isShippedDefaultTerms(brandingTerms: string | null | undefined): boolean {
  const stored = sameWords(brandingTerms ?? "");
  return stored === "" || SHIPPED_DEFAULT_WORDS.includes(stored);
}

/** True for a section heading, which templates render bold and without a bullet. */
export function isTermsHeading(line: string): boolean {
  return line.trim().endsWith(":");
}

/**
 * Choose the terms to print on a transactional document (invoice, receipt,
 * credit note): only the work that document actually covers.
 */
export function pickDocumentTerms(
  brandingTerms: string | null | undefined,
  kind: DocumentWorkKind,
): string {
  if (!isShippedDefaultTerms(brandingTerms)) return (brandingTerms ?? "").trim();
  if (kind === "REPAIR") return TERMS_REPAIR;
  if (kind === "SALE") return TERMS_SALE;
  return TERMS_MIXED;
}

// ── Terms written for each document ────────────────────────────────────────
//
// Each document gets the terms a reader of that document needs, grouped under
// headings in the order they matter to them: a quotation explains what
// accepting it means, an invoice how to pay and who owns the goods until then,
// a receipt what to keep it for. Owner-written terms still win over all of it.

export type TermsContext = {
  /** The business's name, as on the letterhead. */
  companyName?: string | null;
  /** Branding tagline; a legal suffix there ("SMC LIMITED") completes the name. */
  companyTagline?: string | null;
  /** How long a quotation stands. */
  validityDays?: number | null;
  /** A receipt for part of the money: ownership has not passed yet. */
  hasBalance?: boolean;
  /**
   * A business in a trade other than repair (lib/trades): its work is not a
   * repair of a device, so the job terms speak of the work in general, and
   * say nothing of warranty where the trade gives none.
   */
  trade?: { warranty: boolean; collects?: boolean } | null;
};

const WORK_HEAD = "The work:";

const TRADE_QUOTE_LINES = [
  "Work starts only after you approve the quoted price.",
  "Availability of materials may affect the timeline and the final cost.",
  "Changes you ask for after approval may change the price and the timeline.",
];

const TRADE_INVOICE_LINES = [
  "Changes agreed after the quotation may change the final amount.",
  "Items not collected after notice may attract storage fees.",
];

/** "SMC LIMITED" reads as "SMC Limited"; short acronyms stay in capitals. */
function legalSuffix(tagline: string): string {
  return tagline
    .trim()
    .split(/\s+/)
    .map((word) => (word.length <= 3 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()))
    .join(" ");
}

/**
 * The name that owns the goods until they are paid for: the registered name
 * where the tagline carries the legal suffix, otherwise the trading name.
 */
export function legalName(ctx: TermsContext = {}): string {
  const name = (ctx.companyName ?? "").trim();
  if (!name) return "the seller";
  const tagline = (ctx.companyTagline ?? "").trim();
  return /\b(smc|ltd|limited|plc|llc|inc)\b/i.test(tagline) && !/\b(ltd|limited)\b/i.test(name)
    ? `${name} ${legalSuffix(tagline)}`
    : name;
}

function ownership(ctx: TermsContext, until: string): string {
  // Fitted parts are a repair's; another trade's work is just goods.
  const what = ctx.trade ? "Goods" : "Goods and fitted parts";
  return `${what} remain the property of ${legalName(ctx)} until ${until}.`;
}

/** A trade that gives no warranty says nothing of one, the maker's included. */
function withoutWarranty(lines: readonly string[], ctx: TermsContext): string[] {
  return ctx.trade && !ctx.trade.warranty ? lines.filter((line) => !/warranty/i.test(line)) : [...lines];
}

const REPAIR_QUOTE_LINES = [
  "A repair starts only after you approve the quoted price.",
  "Parts availability may affect the timeline and the final cost.",
  "Hidden or pre-existing faults may affect the outcome of a repair.",
  "Devices not collected after notice may attract storage fees.",
];

const GOODS_QUOTE_LINES = [
  "Goods are supplied subject to stock availability at the time of order.",
  "Goods carry the manufacturer's warranty only, where applicable.",
];

/**
 * Terms for a quotation: what accepting it means, then both trades under their
 * own headings with this quote's section first, then payment and ownership.
 * Owner-written terms are printed as-is and never split up.
 */
export function quotationTerms(
  brandingTerms: string | null | undefined,
  kind: "REPAIR" | "SALE",
  ctx: TermsContext = {},
): string {
  if (!isShippedDefaultTerms(brandingTerms)) return (brandingTerms ?? "").trim();
  const days = ctx.validityDays && ctx.validityDays > 0 ? ctx.validityDays : 30;
  const quote = [
    "This quotation:",
    `It is valid for ${days} days from the date of issue. Prices may change after that.`,
    kind === "SALE" ? "Goods are ordered only once you accept it." : "Work starts only once you accept it.",
  ];
  const repairs = ctx.trade ? [WORK_HEAD, ...TRADE_QUOTE_LINES] : [REPAIRS_HEAD, ...REPAIR_QUOTE_LINES];
  const goods = [GOODS_HEAD, ...withoutWarranty(GOODS_QUOTE_LINES, ctx)];
  const payment = [
    "Payment and ownership:",
    "Payment is due in full before delivery or collection, unless agreed otherwise in writing.",
    ownership(ctx, "paid for in full"),
  ];
  // Only the trade the quotation is for (design review AI2b): five laptops
  // were quoted with "a repair starts only after you approve the quoted price".
  const trades = kind === "SALE" ? goods : repairs;
  return [...quote, ...trades, ...payment].join("\n");
}

/**
 * Terms for an invoice: how to pay, who owns the goods until then, and only
 * the trade the invoice is for.
 */
export function invoiceTerms(
  brandingTerms: string | null | undefined,
  kind: DocumentWorkKind,
  ctx: TermsContext = {},
): string {
  if (!isShippedDefaultTerms(brandingTerms)) return (brandingTerms ?? "").trim();
  const lines = [
    "Payment:",
    "Payment is due by the due date shown, or on receipt of this invoice if none is shown.",
    "When paying by bank transfer, quote the invoice number as the reference.",
    "Ownership:",
    ownership(ctx, "this invoice is paid in full"),
  ];
  if (kind !== "SALE" && ctx.trade) {
    // A business that delivers or installs says nothing of uncollected items.
    lines.push(WORK_HEAD, ...TRADE_INVOICE_LINES.filter((line) => ctx.trade?.collects !== false || !/not collected/.test(line)));
  } else if (kind !== "SALE") {
    lines.push(
      REPAIRS_HEAD,
      "Hidden or pre-existing faults may affect the outcome of a repair.",
      "Devices not collected after notice may attract storage fees.",
    );
  }
  if (kind !== "REPAIR") {
    lines.push(
      GOODS_HEAD,
      ...withoutWarranty([
        "Goods carry the manufacturer's warranty only, where applicable.",
        "Goods are not returnable except under warranty or by prior agreement.",
      ], ctx),
    );
    if (ctx.trade && !ctx.trade.warranty) lines.push("Goods are not returnable except by prior agreement.");
  }
  return lines.join("\n");
}

/** Terms for a credit note: what it does, and what happens to the credit. */
export function creditNoteTerms(brandingTerms: string | null | undefined): string {
  if (!isShippedDefaultTerms(brandingTerms)) return (brandingTerms ?? "").trim();
  return [
    "This credit note reduces the amount owed on the document it refers to.",
    "Any credit remaining can be refunded or used against a future purchase, by agreement.",
  ].join("\n");
}

/** Terms for a receipt: what to keep it for, and ownership while money is owed. */
export function receiptTerms(
  brandingTerms: string | null | undefined,
  kind: DocumentWorkKind,
  ctx: TermsContext = {},
): string {
  if (!isShippedDefaultTerms(brandingTerms)) return (brandingTerms ?? "").trim();
  const lines = [
    ctx.trade && !ctx.trade.warranty
      ? "Keep this receipt: it is your proof of payment."
      : "Keep this receipt: it is your proof of payment and is needed for any warranty claim.",
  ];
  if (ctx.hasBalance) lines.push(ownership(ctx, "the balance is paid in full"));
  if (kind !== "REPAIR") {
    lines.push(ctx.trade && !ctx.trade.warranty
      ? "Goods are not returnable except by prior agreement."
      : "Goods are not returnable except under warranty or by prior agreement.");
  }
  lines.push("This is a computer-generated receipt and is valid without a signature.");
  return lines.join("\n");
}

/** Back-compat wrapper for callers that only know repair-or-not. */
export function pickQuoteTerms(brandingTerms: string | null | undefined, isRepair: boolean): string {
  return quotationTerms(brandingTerms, isRepair ? "REPAIR" : "SALE");
}
