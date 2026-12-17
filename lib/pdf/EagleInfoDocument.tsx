/**
 * EagleInfoDocument — Default document template matching Eagle Info's house style.
 *
 * Layout (matches Quote_EISL-000014.pdf):
 *   ┌──────────────────────────────────────────────────────────┐
 *   │  [Logo]  Company Name            Estimate / Invoice  │
 *   │  Address · Phone · Email         #EISL-000014        │
 *   │                                  BALANCE DUE         │
 *   │                                  UGX 21,800,000      │
 *   ├──────────────────────────────────────────────────────────┤
 *   │  TO                     Quote Date:  May 29, 2026    │
 *   │  AVSI Foundation        Terms:       30 Days         │
 *   │  email · location       Due Date:    -               │
 *   ├──────────────────────────────────────────────────────────┤
 *   │  #  ITEM & DESCRIPTION      QTY      RATE     AMOUNT │
 *   │  1  Adobe CC 2025                    …        …      │
 *   │     SKU: EIS008SXX001                                 │
 *   │                              Sub Total  UGX …        │
 *   │                              Total      UGX …        │
 *   │                              Paid       UGX …        │
 *   │                              Balance    UGX …        │
 *   │  AMOUNT IN WORDS / NOTES  beside the totals          │
 *   ├──────────────────────────────────────────────────────────┤
 *   │  PAYMENT DETAILS  bank 1 │ bank 2 │ bank 3            │
 *   │  TERMS & CONDITIONS (full width)                      │
 *   │  closing note (Branding footer line), small           │
 *   └──────────────────────────────────────────────────────────┘
 */
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import { isTermsHeading } from "@/lib/quote-terms";
import { QuotationPromoFooter, PROMO_PINNED_HEIGHT, type QuotationPromo } from "@/lib/pdf/QuotationPromoStrip";
// Palette and rhythm come from lib/pdf/house, so this template and the delivery
// note, job card and statement cannot drift apart into slightly different greys.
import { DIVIDER, FAINT, INK, LABEL_SZ, MUTED, NAVY, PANEL, SHADE, SP, WHITE, ZEBRA, softBreaks } from "@/lib/pdf/house";
import { hasValue } from "@/lib/pdf/pdf-utils";
import { pageOfPages, tidyText } from "@/lib/pdf/pdf-text";

// ── Styles ─────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  page: {
    paddingHorizontal: 40,
    paddingTop: 0,
    // Room for the fixed page footer AND the pinned promo strip above it, so
    // body content can never run into either. The strip used to flow after the
    // content, which meant a nearly-full page pushed it onto a sheet of its own.
    paddingBottom: 44 + PROMO_PINNED_HEIGHT,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: INK,
    backgroundColor: WHITE,
  },

  // Full-bleed accent bar. Every document gets one now: it seals the top edge
  // and stops the page starting on nothing.
  topRule: { height: 4, marginHorizontal: -40 },
  headPad: { height: SP.lg },

  // ── Header ──
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: SP.md },
  headerLeft: { flex: 1, paddingRight: 24 },
  logo: { width: 150, height: 44, marginBottom: 6, objectFit: "contain" },
  companyName: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 3, letterSpacing: -0.15 },
  // One quiet contact line instead of a stack of bold PHONE:/EMAIL:/WEB: labels,
  // which shouted louder than the company name above them.
  companyLine: { fontSize: 8, color: MUTED, lineHeight: 1.5 },

  headerRight: { width: 190, alignItems: "flex-end" },
  docTitle: { fontSize: 24, fontFamily: "Helvetica-Bold", letterSpacing: -0.5, marginBottom: 2 },
  docNumber: { fontSize: 8.5, color: MUTED, letterSpacing: 0.3, marginBottom: SP.md },
  // The one number a reader looks for first, so it gets the accent edge.
  // Paid is a mark of its own, not a value in the Due Date row.
  paidStamp: { fontSize: 8, fontFamily: "Helvetica-Bold", color: "#15803D", borderWidth: 1, borderColor: "#15803D", borderRadius: 2, paddingHorizontal: 7, paddingVertical: 2.5, letterSpacing: 1.2, textTransform: "uppercase", marginBottom: SP.sm },
  balanceBox: { borderWidth: 1, borderColor: DIVIDER, borderLeftWidth: 3, borderRadius: 3, paddingHorizontal: 12, paddingVertical: 9, alignItems: "flex-end", width: "100%", backgroundColor: PANEL },
  balanceLabel: { fontSize: LABEL_SZ, fontFamily: "Helvetica-Bold", color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 4 },
  balanceAmount: { fontSize: 16, fontFamily: "Helvetica-Bold", letterSpacing: -0.3 },

  // ── Party / meta band ──
  // A single soft panel rather than two floating columns with competing
  // underlines. It anchors the upper page and separates "who and when" from
  // "what and how much".
  band: { flexDirection: "row", backgroundColor: PANEL, borderRadius: 3, paddingVertical: SP.sm + 2, paddingHorizontal: SP.md, marginBottom: SP.md },
  bandLeft: { flex: 1, paddingRight: SP.md },
  // Centred, so a three-row meta column sits against the middle of a five-line
  // address rather than hanging from its top edge.
  bandRight: { width: 210, borderLeftWidth: 1, borderLeftColor: DIVIDER, paddingLeft: SP.md, justifyContent: "center" },
  toLabel: { fontSize: LABEL_SZ, fontFamily: "Helvetica-Bold", color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 5 },
  toName: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 2, letterSpacing: -0.15 },
  toAttn: { fontSize: 8.5, fontFamily: "Helvetica-Bold", marginBottom: 3 },
  toLine: { fontSize: 8.5, color: MUTED, marginBottom: 1.5 },
  dateRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 5 },
  dateLabel: { fontSize: 8.5, color: MUTED },
  dateValue: { fontSize: 8.5, fontFamily: "Helvetica-Bold", textAlign: "right" },

  // ── Line-items table ──
  table: { marginBottom: SP.sm },
  tableHead: { flexDirection: "row", backgroundColor: NAVY, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 2 },
  th: { fontSize: 7.5, fontFamily: "Helvetica-Bold", textTransform: "uppercase", letterSpacing: 0.7, color: WHITE },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: DIVIDER, paddingVertical: 8, paddingHorizontal: 10, alignItems: "flex-start" },
  // Barely-there tint on alternate rows. On a thirty-line quotation it keeps the
  // eye on one row across the full width; on a three-line one it is invisible.
  tableRowAlt: { backgroundColor: ZEBRA },
  emptyRow: { paddingVertical: 14, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: DIVIDER },
  emptyText: { fontSize: 8.5, color: FAINT, fontStyle: "italic" },
  colNum:   { width: 22 },
  colDesc:  { flex: 1, minWidth: 0, paddingRight: 10 },
  colQty:   { width: "12%", textAlign: "center" },
  colRate:  { width: "18%", textAlign: "right" },
  colAmt:   { width: "18%", textAlign: "right" },
  itemName: { fontSize: 9, fontFamily: "Helvetica-Bold", marginBottom: 2, lineHeight: 1.35 },
  itemSku:  { fontSize: 7.5, color: MUTED, letterSpacing: 0.2 },
  cell:     { fontSize: 9 },
  cellMuted:{ fontSize: 9, color: MUTED },
  // The amount is what a reader scans down the page for, so it carries weight
  // while the unit rate beside it stays quiet.
  cellAmount:{ fontSize: 9, fontFamily: "Helvetica-Bold" },

  // ── Totals ──
  // The amount in words and any notes sit to the left of the totals, the way a
  // printed invoice reads: what it comes to in words, then the figures.
  summary: { flexDirection: "row", marginTop: SP.sm, gap: SP.lg },
  summaryLeft: { flex: 1, paddingTop: 5 },
  totalsWrap: { width: 250 },
  wordsLabel: { fontSize: LABEL_SZ, fontFamily: "Helvetica-Bold", color: MUTED, letterSpacing: 0.8, textTransform: "uppercase" },
  wordsText: { fontSize: 9, fontFamily: "Helvetica-Bold", color: INK, marginTop: 3, lineHeight: 1.4 },
  notesBlock: { marginTop: SP.md },
  notesText: { fontSize: 8.5, color: INK, lineHeight: 1.45, marginTop: 3 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 },
  totalLabel: { fontSize: 9, color: MUTED },
  totalValue: { fontSize: 9, textAlign: "right" },
  // A rule above the grand total instead of a box around every row: the eye
  // needs one break between the arithmetic and its result.
  totalRowBold: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: INK, marginTop: 2 },
  totalLabelBold: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  totalValueBold: { fontSize: 10, fontFamily: "Helvetica-Bold", textAlign: "right" },
  balanceDueRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, paddingHorizontal: 10, backgroundColor: SHADE, borderRadius: 3, borderLeftWidth: 3, marginTop: SP.xs },

  // ── Footer ──
  // A flexGrow spacer here would anchor this block to the foot of the page,
  // but react-pdf lets it consume the whole remaining page and pushes the
  // footer onto a second sheet -- a six-line quotation came out two pages
  // long. Trailing whitespace is the cheaper problem.
  // Bank details get a panel of their own across the page, accounts side by
  // side: it is the part of an invoice a customer acts on, and it was tucked
  // under the notes.
  payPanel: { marginTop: SP.lg, borderWidth: 1, borderColor: DIVIDER, borderRadius: 3 },
  payHead: { backgroundColor: PANEL, paddingVertical: 6, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: DIVIDER },
  payRow: { flexDirection: "row" },
  payCol: { flex: 1, paddingVertical: 8, paddingHorizontal: 10 },
  payColDivided: { borderLeftWidth: 1, borderLeftColor: DIVIDER },
  termsBlock: { marginTop: SP.lg, paddingTop: SP.sm, borderTopWidth: 1, borderTopColor: DIVIDER },
  // Where the client signs to accept a quotation.
  acceptBlock: { marginTop: SP.md, paddingTop: 6, borderTopWidth: 1, borderTopColor: DIVIDER },
  acceptText: { fontSize: 8.5, color: INK, lineHeight: 1.3 },
  acceptRow: { flexDirection: "row", gap: SP.lg, marginTop: 18 },
  acceptCol: { flex: 1, borderTopWidth: 1, borderTopColor: INK, paddingTop: 3 },
  acceptLabel: { fontSize: 7.5, color: MUTED },
  closingNote: { marginTop: SP.md, fontSize: 7.5, color: MUTED, textAlign: "center" },

  // ── Fixed page footer ──
  // Without this the page simply stopped, leaving a third of the sheet blank
  // and no way to tell a two-page invoice from a one-page one.
  pageFoot: {
    position: "absolute", bottom: 24, left: 40, right: 40,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    borderTopWidth: 1, borderTopColor: DIVIDER, paddingTop: 7,
  },
  pageFootText: { fontSize: 7, color: FAINT, letterSpacing: 0.4 },
  footerLabel: { fontSize: LABEL_SZ, fontFamily: "Helvetica-Bold", color: MUTED, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 5 },
  footerTermHead: { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: INK, marginTop: 4, marginBottom: 1 },
  footerTermLine: { fontSize: 8.5, color: INK, lineHeight: 1.3, marginBottom: 0.5 },
  bankName: { fontSize: 9, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  bankLine: { fontSize: 8.5, color: INK, marginBottom: 1.5 },
});

// ── Types ──────────────────────────────────────────────────────────────────────

export type EagleInfoLineItem = {
  name: string;
  sku?: string | null;
  quantity: number;
  rate: string;       // pre-formatted
  amount: string;     // pre-formatted
};

export type EagleInfoDocumentProps = {
  // Company
  companyName: string;
  companyAddress: string;
  companyPhone?: string | null;
  companyEmail?: string | null;
  companyWebsite?: string | null;
  /** Tax Identification Number, printed under the contact lines when set. */
  companyTaxId?: string | null;
  companyLogoUrl?: string | null;

  // Document meta
  docTitle: string;          // "Quotation" | "Invoice" | "Receipt" | "Credit note"
  docNumber: string;
  docDate: string;
  primaryDateLabel?: string; // overrides the "<docTitle> Date:" row label, e.g. "Invoice date"
  terms?: string | null;     // "30 Days"
  /** Label for the terms row: "Valid until" on a quotation, "Method" on a refund. */
  termsLabel?: string | null;
  dueDate?: string | null;
  /** Label for the due-date row: "Estimated time" on a repair quotation. */
  dueDateLabel?: string | null;
  /** A word stamped under the number, e.g. "Paid". Never put it in the due-date row. */
  paidStamp?: string | null;
  /** Quotations: a line for the client to sign their acceptance. */
  acceptanceLine?: boolean;
  metaRows?: Array<{ label: string; value: string }> | null; // overrides the date/terms/due rows
  topRuleColor?: string | null;  // full-width accent bar at the very top (e.g. receipts)

  // Client
  clientLabel?: string;      // "To" (default) | "Bill to"
  clientName: string;
  /** The person to address inside a company — printed as "Attn: …". */
  clientAttn?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientLocation?: string | null;
  clientAddress?: string | null;
  clientAccountNumber?: string | null;

  // Line items
  lineItems: EagleInfoLineItem[];

  // Totals
  subTotal?: string | null;
  discountLabel?: string | null;  // e.g. "Discount"
  discountAmount?: string | null; // pre-formatted, shown as a deduction
  vatLabel?: string | null;   // e.g. "VAT (18%)"
  vatAmount?: string | null;  // pre-formatted
  totalLabel?: string;        // "Total"
  totalAmount: string;
  /** Credit notes against the document, pre-formatted; shown as a deduction after the total. */
  creditedAmount?: string | null;
  paymentMade?: string | null;
  /** "Refunded" on a credit note. */
  paymentMadeLabel?: string | null;
  balanceDue: string;
  /** "Credit remaining" on a credit note. */
  balanceDueLabel?: string | null;
  /**
   * False where nothing is owed: a quotation has no payment and no balance
   * yet, and a refund is money already returned.
   */
  showBalance?: boolean;
  /** Header-card overrides. A receipt leads with "Amount paid", not a nil balance. */
  headlineLabel?: string | null;
  /** The total written out, printed under the totals block when supplied. */
  amountInWords?: string | null;
  headlineAmount?: string | null;

  // Footer
  /** For the customer: printed beside the totals. */
  notes?: string | null;
  /** The organisation's standing footer line (Branding → footer). Small, at the end. */
  closingNote?: string | null;
  paymentTo?: string | null; // multi-line bank details
  termsText?: string | null;
  promo?: QuotationPromo | null;
};

// ── Component ─────────────────────────────────────────────────────────────────

export function EagleInfoDocument(props: EagleInfoDocumentProps) {
  const {
    companyName, companyAddress, companyPhone, companyEmail, companyWebsite, companyTaxId, companyLogoUrl,
    docTitle, docNumber, docDate, primaryDateLabel, terms, termsLabel, dueDate, dueDateLabel, metaRows, topRuleColor, paidStamp, acceptanceLine,
    clientLabel = "To", clientName, clientAttn, clientEmail, clientPhone, clientLocation, clientAddress, clientAccountNumber,
    lineItems,
    subTotal, discountLabel, discountAmount, vatLabel, vatAmount, totalLabel = "Total", totalAmount, creditedAmount, paymentMade, paymentMadeLabel, balanceDue, balanceDueLabel, showBalance = true,
    headlineLabel, headlineAmount, amountInWords,
    notes, closingNote, paymentTo, termsText, promo,
  } = props;

  // A row with nothing in it ("Terms -") reads as a form left unfinished,
  // so only the rows that carry a value are printed.
  const dateRows = (metaRows && metaRows.length > 0
    ? metaRows
    : [
        { label: primaryDateLabel || `${docTitle} date`, value: docDate },
        { label: termsLabel || "Terms",       value: terms ?? "" },
        { label: dueDateLabel || "Due date",  value: dueDate ?? "" },
      ]).filter((row) => row.value && row.value.trim() && row.value.trim() !== "-")
    // An empty field is left out, whatever placeholder the caller had for it.
    .filter((row) => hasValue(row.value))
    // A long reference wraps at its separators, not through the middle of a part.
    .map((row) => ({ label: row.label, value: softBreaks(tidyText(row.value)) }));

  // A line with no description is an empty row left in the editor, not
  // something the customer is being charged for.
  const items = lineItems.filter((item) => item.name && item.name.trim());
  // Printed text is tidied where it is printed: repeated spaces typed into an
  // item name or a note collapse to one.
  const partyLine = (v?: string | null) => (hasValue(v) ? tidyText(v) : "");
  const party = {
    name: partyLine(clientName),
    // No "Attn:" line that only repeats the name above it (AI1f).
    attn: partyLine(clientAttn).toLowerCase() === partyLine(clientName).toLowerCase() ? "" : partyLine(clientAttn),
    email: partyLine(clientEmail),
    phone: partyLine(clientPhone),
    address: partyLine(clientAddress),
    account: partyLine(clientAccountNumber),
    location: partyLine(clientLocation),
  };
  // Nobody on file: say so, as the sale receipt does, rather than print an
  // empty "Bill to" box (design review AI2c).
  if (!party.name && !party.email && !party.phone && !party.address && !party.account && !party.location) {
    party.name = "Walk-in customer";
  }

  // Receipts pass their own colour; everything else takes the house navy. This
  // is the single hue that moves, and it appears in exactly three places: the
  // top edge, the balance card, and the balance bar.
  const accent = topRuleColor || NAVY;

  // The letterhead under the logo: who issued this, where they are, and how to
  // reach them. Each street line keeps its own row (callers pass them newline
  // separated) rather than running into one long comma-joined line, phones sit
  // together, and email and site share the last row. Collapsing all five into
  // one paragraph was unreadable once a real address and two numbers were set;
  // giving each a bold "PHONE:" label, as this once did, was louder than the
  // company name above it.
  const companyLines = [
    ...companyAddress.split("\n").map((l) => l.trim()),
    companyPhone ?? "",
    [companyEmail, companyWebsite].filter(Boolean).join("   ·   "),
    // Its own line, and only when set: a URA TIN is what a customer or an
    // auditor looks for to tie the document to a registered business, and it
    // reads as an account number if it trails the phone and email.
    companyTaxId ? `TIN: ${companyTaxId}` : "",
  ].filter((l) => l && l.trim());

  // Bank details: one or more accounts, each a block of lines. Blank lines
  // separate accounts (so "Pay to" can list multiple bank accounts).
  const bankBlocks = (paymentTo ?? "")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);

  return (
    <Document title={`${docTitle} ${docNumber}`}>
      <Page size="A4" style={s.page}>

        <View style={[s.topRule, { backgroundColor: accent }]} fixed />
        <View style={s.headPad} />

        {/* ── Header ── */}
        <View style={s.header}>
          {/* Left: logo + company */}
          <View style={s.headerLeft}>
            {companyLogoUrl ? (
              // eslint-disable-next-line jsx-a11y/alt-text
              <Image style={s.logo} src={companyLogoUrl} />
            ) : null}
            <Text style={s.companyName}>{companyName}</Text>
            {companyLines.map((line, i) => (
              <Text key={i} style={s.companyLine}>{line}</Text>
            ))}
          </View>

          {/* Right: doc type + the headline number */}
          <View style={s.headerRight}>
            <Text style={s.docTitle}>{docTitle}</Text>
            <Text style={paidStamp ? [s.docNumber, { marginBottom: 5 }] : s.docNumber}>{docNumber}</Text>
            {paidStamp ? <Text style={s.paidStamp}>{paidStamp}</Text> : null}
            <View style={[s.balanceBox, { borderLeftColor: accent }]}>
              <Text style={s.balanceLabel}>{headlineLabel || "Balance due"}</Text>
              <Text style={s.balanceAmount}>{headlineAmount || balanceDue}</Text>
            </View>
          </View>
        </View>

        {/* ── Who and when ── */}
        <View style={s.band} wrap={false}>
          <View style={s.bandLeft}>
            <Text style={s.toLabel}>{clientLabel}</Text>
            {/* Only what has a value: an empty phone or email is left out, never
                filled with a placeholder. */}
            {party.name    ? <Text style={s.toName}>{party.name}</Text>           : null}
            {party.attn    ? <Text style={s.toAttn}>Attn: {party.attn}</Text>     : null}
            {party.email   ? <Text style={s.toLine}>{party.email}</Text>          : null}
            {party.phone   ? <Text style={s.toLine}>{party.phone}</Text>          : null}
            {party.address ? <Text style={s.toLine}>{party.address}</Text>        : null}
            {party.account ? <Text style={s.toLine}>Account: {party.account}</Text> : null}
            {party.location? <Text style={s.toLine}>{party.location}</Text>       : null}
          </View>
          <View style={s.bandRight}>
            {dateRows.map((dr, i) => (
              <View key={i} style={s.dateRow}>
                <Text style={s.dateLabel}>{dr.label}</Text>
                <Text style={s.dateValue}>{dr.value}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── Line items table ── */}
        <View style={s.table}>
          {/* Repeats at the top of every page, so a long invoice stays readable. */}
          <View style={s.tableHead} fixed>
            <Text style={[s.th, s.colNum]}>#</Text>
            <Text style={[s.th, s.colDesc]}>Item &amp; Description</Text>
            <Text style={[s.th, s.colQty]}>Qty</Text>
            <Text style={[s.th, s.colRate]}>Rate</Text>
            <Text style={[s.th, s.colAmt]}>Amount</Text>
          </View>

          {/* Data rows. wrap={false} keeps a description and its price together
              rather than splitting one item across a page break. */}
          {items.map((item, idx) => (
            <View key={idx} style={idx % 2 === 1 ? [s.tableRow, s.tableRowAlt] : s.tableRow} wrap={false}>
              <Text style={[s.cellMuted, s.colNum]}>{idx + 1}</Text>
              <View style={s.colDesc}>
                <Text style={s.itemName}>{softBreaks(tidyText(item.name))}</Text>
                {item.sku ? <Text style={s.itemSku}>{/^[A-Za-z ]+:/.test(item.sku) ? "" : "SKU: "}{softBreaks(tidyText(item.sku))}</Text> : null}
              </View>
              <Text style={[s.cell, s.colQty]}>{String(item.quantity)}</Text>
              <Text style={[s.cellMuted, s.colRate]}>{item.rate}</Text>
              <Text style={[s.cellAmount, s.colAmt]}>{item.amount}</Text>
            </View>
          ))}

          {items.length === 0 ? (
            <View style={s.emptyRow}>
              <Text style={s.emptyText}>No items on this document.</Text>
            </View>
          ) : null}
        </View>

        {/* ── Amount in words and notes | totals ── */}
        <View style={s.summary} wrap={false}>
          <View style={s.summaryLeft}>
            {amountInWords ? (
              <>
                <Text style={s.wordsLabel}>Amount in words</Text>
                <Text style={s.wordsText}>{amountInWords}</Text>
              </>
            ) : null}
            {notes ? (
              <View style={amountInWords ? s.notesBlock : undefined}>
                <Text style={s.wordsLabel}>Notes</Text>
                <Text style={s.notesText}>{softBreaks(tidyText(notes))}</Text>
              </View>
            ) : null}
          </View>
          <View style={s.totalsWrap}>
            {subTotal ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>Subtotal</Text>
                <Text style={s.totalValue}>{subTotal}</Text>
              </View>
            ) : null}
            {discountAmount ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>{discountLabel || "Discount"}</Text>
                <Text style={s.totalValue}>-{discountAmount}</Text>
              </View>
            ) : null}
            {vatLabel && vatAmount ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>{vatLabel}</Text>
                <Text style={s.totalValue}>{vatAmount}</Text>
              </View>
            ) : null}
            {/* With no balance row the total is the last word, so it takes the
                shaded bar the balance would have had. */}
            {/* The rule above Total separates it from the sums above; with none
                above (a receipt with no sub-total) it is a line over nothing. */}
            <View style={showBalance
              ? (subTotal || discountAmount || (vatLabel && vatAmount) ? s.totalRowBold : [s.totalRowBold, { borderTopWidth: 0, marginTop: 0 }])
              : [s.balanceDueRow, { borderLeftColor: accent }]}>
              <Text style={s.totalLabelBold}>{totalLabel}</Text>
              <Text style={s.totalValueBold}>{totalAmount}</Text>
            </View>
            {creditedAmount ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>Credited</Text>
                <Text style={s.totalValue}>-{creditedAmount}</Text>
              </View>
            ) : null}
            {paymentMade ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>{paymentMadeLabel || "Amount paid"}</Text>
                <Text style={s.totalValue}>{paymentMade}</Text>
              </View>
            ) : null}
            {showBalance ? (
              <View style={[s.balanceDueRow, { borderLeftColor: accent }]}>
                <Text style={s.totalLabelBold}>{balanceDueLabel || "Balance due"}</Text>
                <Text style={s.totalValueBold}>{balanceDue}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* ── Payment details ── */}
        {bankBlocks.length > 0 ? (
          <View style={s.payPanel} wrap={false}>
            <View style={s.payHead}>
              <Text style={s.wordsLabel}>Payment details</Text>
            </View>
            {/* Three accounts to a row; a fourth starts a new row. */}
            {Array.from({ length: Math.ceil(bankBlocks.length / 3) }, (_, r) => bankBlocks.slice(r * 3, r * 3 + 3)).map((row, ri) => (
              <View key={ri} style={ri > 0 ? [s.payRow, { borderTopWidth: 1, borderTopColor: DIVIDER }] : s.payRow}>
                {row.map((lines, bi) => (
                  <View key={bi} style={bi > 0 ? [s.payCol, s.payColDivided] : s.payCol}>
                    <Text style={s.bankName}>{lines[0]}</Text>
                    {lines.slice(1).map((line, i) => (
                      <Text key={i} style={s.bankLine}>{line}</Text>
                    ))}
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        {/* ── Terms ── Allowed to wrap: pinning a tall terms block whole pushed
            a six-line quotation onto a second sheet. */}
        {termsText ? (
          <View style={s.termsBlock}>
            <Text style={s.footerLabel}>Terms &amp; Conditions</Text>
            {termsText.split("\n").map((l) => l.trim()).filter(Boolean).map((line, i) => (
              <Text key={i} style={isTermsHeading(line) ? s.footerTermHead : s.footerTermLine}>{line}</Text>
            ))}
          </View>
        ) : null}

        {/* ── Acceptance ── kept whole: a signature rule alone on a page signs nothing. */}
        {acceptanceLine ? (
          <View style={s.acceptBlock} wrap={false}>
            <Text style={s.acceptText}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>Acceptance: </Text>
              I accept this quotation and authorise the work or supply described above.
            </Text>
            <View style={s.acceptRow}>
              <View style={s.acceptCol}><Text style={s.acceptLabel}>Client name</Text></View>
              <View style={s.acceptCol}><Text style={s.acceptLabel}>Signature</Text></View>
              <View style={[s.acceptCol, { flex: 0.6 }]}><Text style={s.acceptLabel}>Date</Text></View>
            </View>
          </View>
        ) : null}

        {closingNote ? <Text style={s.closingNote}>{closingNote}</Text> : null}

        {/* Sits directly above the page footer: 24 for the footer's offset plus
            its own single line and rule. */}
        <QuotationPromoFooter promo={promo} bottom={24 + 18} />

        {/* Pinned to every page: identifies a loose sheet, and makes it obvious
            when a document runs to more than one page. */}
        <View style={s.pageFoot} fixed>
          <Text style={s.pageFootText}>
            {[companyName, `${docTitle} ${docNumber}`].filter(Boolean).join("   ·   ")}
          </Text>
          <Text
            style={s.pageFootText}
            render={({ pageNumber, totalPages }) => pageOfPages(pageNumber, totalPages)}
          />
        </View>

      </Page>
    </Document>
  );
}
