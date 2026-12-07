/**
 * Purchasing documents -- purchase request, purchase order, goods received
 * note and supplier bill -- in the house style.
 *
 * These were HTML print pages with a letterhead of their own, so a purchase
 * order sent to a supplier did not look like it came from the business that
 * sends its clients invoices. The four now share the chrome in lib/pdf/house
 * and differ only in what they say, which lib/pdf/generate-purchasing.ts
 * works out per kind. An empty field prints nothing, never a placeholder.
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import {
  AmountInWordsLine, DIVIDER, HouseLetterhead, HousePageFooter, HouseTopRule,
  INK, MUTED, NAVY, SHADE, SP, companyLetterheadLines, house, softBreaks,
} from "@/lib/pdf/house";
import { tidyText } from "@/lib/pdf/pdf-text";
import { hasValue } from "@/lib/pdf/pdf-utils";

export type PurchasingParty = { label: string; name: string; lines: string[] };
export type PurchasingColumn = {
  key: string;
  label: string;
  /** Fixed share of the row; the description column takes what is left. */
  width?: string;
  align?: "left" | "right" | "center";
  strong?: boolean;
  muted?: boolean;
};
export type PurchasingRow = { description: string; sub?: string | null; cells: Record<string, string> };

export type PurchasingDocumentProps = {
  branding: {
    companyName: string;
    companyAddressLine1?: string | null;
    companyAddressLine2?: string | null;
    companyContacts?: string | null;
    companyEmail?: string | null;
    companyWebsite?: string | null;
    companyTaxId?: string | null;
    companyLogoUrl?: string | null;
  };
  title: string;
  number: string;
  /** "Paid" on a settled bill, as the invoice prints it. */
  paidStamp?: string | null;
  /** A document that is not final: draft, rejected, cancelled. */
  statusMark?: string | null;
  headline?: { label: string; value: string; isText?: boolean } | null;
  parties: PurchasingParty[];
  details: Array<{ label: string; value: string }>;
  columns: PurchasingColumn[];
  rows: PurchasingRow[];
  emptyText: string;
  totals: Array<{ label: string; value: string; grand?: boolean }>;
  amountWords?: string | null;
  notes: Array<{ label: string; text: string }>;
  terms?: string[];
  signatures: string[];
};

const s = StyleSheet.create({
  titleLong: { fontSize: 19, letterSpacing: -0.4 },
  paidStamp: { fontSize: 8, fontFamily: "Helvetica-Bold", color: "#15803D", borderWidth: 1, borderColor: "#15803D", borderRadius: 2, paddingHorizontal: 7, paddingVertical: 2.5, letterSpacing: 1.2, textTransform: "uppercase", marginBottom: SP.sm },
  statusMark: { fontSize: 8, fontFamily: "Helvetica-Bold", color: "#B91C1C", borderWidth: 1, borderColor: "#B91C1C", borderRadius: 2, paddingHorizontal: 7, paddingVertical: 2.5, letterSpacing: 0.6, marginBottom: SP.sm },

  colNum: { width: 22 },
  colDesc: { flex: 1, minWidth: 0, paddingRight: 10 },
  itemName: { fontSize: 9, fontFamily: "Helvetica-Bold", lineHeight: 1.35 },
  itemSub: { fontSize: 7.5, color: MUTED, letterSpacing: 0.2, marginTop: 2 },
  metaWrap: { flex: 1, marginLeft: SP.sm },

  summary: { flexDirection: "row", marginTop: SP.sm, gap: SP.lg },
  summaryLeft: { flex: 1 },
  totalsWrap: { width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 },
  totalLabel: { fontSize: 9, color: MUTED },
  totalValue: { fontSize: 9, textAlign: "right" },
  grandRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, paddingHorizontal: 10, backgroundColor: SHADE, borderRadius: 3, borderLeftWidth: 3, borderLeftColor: NAVY, marginTop: SP.xs },
  grandText: { fontSize: 10, fontFamily: "Helvetica-Bold" },

  noteBlock: { marginTop: SP.sm },
  noteText: { fontSize: 8.5, color: INK, lineHeight: 1.45 },
  termLine: { fontSize: 7.5, color: MUTED, lineHeight: 1.5 },

  sigWrap: { marginTop: SP.lg, borderTopWidth: 1, borderTopColor: DIVIDER, paddingTop: SP.md },
  sigRow: { flexDirection: "row", gap: SP.xl },
  sigCol: { flex: 1 },
  sigLine: { borderBottomWidth: 1, borderBottomColor: INK, marginTop: 30, marginBottom: 5 },
  sigLabel: { fontSize: 7.5, color: MUTED },
  sigDate: { fontSize: 7.5, color: MUTED, marginTop: 10 },
});

function align(col: PurchasingColumn) {
  return { width: col.width, textAlign: col.align ?? "right" } as const;
}

export function PurchasingDocument(props: PurchasingDocumentProps) {
  const { branding, title, number, paidStamp, statusMark, headline, parties, details, columns, rows, emptyText, totals, amountWords, notes, terms, signatures } = props;
  const companyName = branding.companyName;
  const letterhead = companyLetterheadLines({
    companyAddress: [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n"),
    companyPhone: branding.companyContacts,
    companyEmail: branding.companyEmail,
    companyWebsite: branding.companyWebsite,
    companyTaxId: branding.companyTaxId,
  });
  const shownDetails = details.filter((d) => hasValue(d.value));
  const shownNotes = notes.filter((n) => hasValue(n.text));
  const hasLeft = Boolean(amountWords) || shownNotes.length > 0;

  return (
    <Document title={`${title} ${number}`}>
      <Page size="A4" style={house.page}>
        <HouseTopRule />
        <View style={house.headPad} />

        <View style={house.header}>
          <HouseLetterhead companyName={companyName} companyLogoUrl={branding.companyLogoUrl} lines={letterhead} />
          <View style={house.headerRight}>
            <Text style={title.length > 14 ? [house.docTitle, s.titleLong] : house.docTitle}>{title}</Text>
            <Text style={paidStamp || statusMark ? [house.docNumber, { marginBottom: 5 }] : house.docNumber}>#{number}</Text>
            {paidStamp ? <Text style={s.paidStamp}>{paidStamp}</Text> : null}
            {statusMark ? <Text style={s.statusMark}>{statusMark}</Text> : null}
            {headline && hasValue(headline.value) ? (
              <View style={[house.card, { borderLeftColor: NAVY }]}>
                <Text style={house.cardLabel}>{headline.label}</Text>
                <Text style={headline.isText ? house.cardValueText : house.cardValue}>{softBreaks(headline.value)}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Who, and the dates and references. */}
        <View style={house.band} wrap={false}>
          {parties.map((party, i) => (
            <View key={i} style={i === 0 ? house.bandCol : house.bandColDivided}>
              <Text style={house.label}>{party.label}</Text>
              {hasValue(party.name) ? <Text style={house.partyName}>{tidyText(party.name)}</Text> : null}
              {party.lines.filter(hasValue).map((line, j) => (
                <Text key={j} style={house.partyLine}>{tidyText(line)}</Text>
              ))}
            </View>
          ))}
          {shownDetails.length > 0 ? (
            <View style={parties.length > 0 ? house.bandColDivided : house.bandCol}>
              <Text style={house.label}>Details</Text>
              {shownDetails.map((d, i) => (
                <View key={i} style={house.metaRow}>
                  <Text style={house.metaLabel}>{d.label}</Text>
                  <Text style={[house.metaValue, s.metaWrap]}>{softBreaks(tidyText(d.value))}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View style={{ marginBottom: SP.sm }}>
          <View style={house.tableHead} fixed>
            <Text style={[house.th, s.colNum]}>#</Text>
            <Text style={[house.th, s.colDesc]}>Item</Text>
            {columns.map((col) => (
              <Text key={col.key} style={[house.th, align(col)]}>{col.label}</Text>
            ))}
          </View>
          {rows.map((row, i) => (
            <View key={i} style={i % 2 === 1 ? [house.tableRow, house.tableRowAlt] : house.tableRow} wrap={false}>
              <Text style={[house.cellMuted, s.colNum]}>{i + 1}</Text>
              <View style={s.colDesc}>
                <Text style={s.itemName}>{softBreaks(tidyText(row.description))}</Text>
                {hasValue(row.sub) ? <Text style={s.itemSub}>{softBreaks(tidyText(row.sub))}</Text> : null}
              </View>
              {columns.map((col) => (
                <Text key={col.key} style={[col.strong ? house.cellStrong : col.muted ? house.cellMuted : house.cell, align(col)]}>
                  {row.cells[col.key] ?? ""}
                </Text>
              ))}
            </View>
          ))}
          {rows.length === 0 ? (
            <View style={house.emptyRow}>
              <Text style={house.emptyText}>{emptyText}</Text>
            </View>
          ) : null}
        </View>

        {hasLeft || totals.length > 0 ? (
          <View style={s.summary} wrap={false}>
            <View style={s.summaryLeft}>
              {amountWords ? <AmountInWordsLine value={amountWords} /> : null}
              {shownNotes.map((n, i) => (
                <View key={i} style={i > 0 || amountWords ? s.noteBlock : undefined}>
                  <Text style={house.sectionLabel}>{n.label}</Text>
                  <Text style={s.noteText}>{softBreaks(tidyText(n.text))}</Text>
                </View>
              ))}
            </View>
            {totals.length > 0 ? (
              <View style={s.totalsWrap}>
                {totals.map((t, i) => (
                  <View key={i} style={t.grand ? s.grandRow : s.totalRow}>
                    <Text style={t.grand ? s.grandText : s.totalLabel}>{t.label}</Text>
                    <Text style={t.grand ? s.grandText : s.totalValue}>{t.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {terms && terms.length > 0 ? (
          <View style={{ marginTop: SP.md }} wrap={false}>
            <Text style={house.sectionLabel}>Terms</Text>
            {terms.map((line, i) => (
              <Text key={i} style={s.termLine}>{line}</Text>
            ))}
          </View>
        ) : null}

        {/* Kept whole: a signature rule alone on a page signs nothing. */}
        {signatures.length > 0 ? (
          <View style={s.sigWrap} wrap={false}>
            <View style={s.sigRow}>
              {signatures.map((label, i) => (
                <View key={i} style={s.sigCol}>
                  <View style={s.sigLine} />
                  <Text style={s.sigLabel}>{label}</Text>
                  <Text style={s.sigDate}>Date</Text>
                </View>
              ))}
              {/* One line keeps to half the width, where a hand signs. */}
              {signatures.length === 1 ? <View style={s.sigCol} /> : null}
            </View>
          </View>
        ) : null}

        <HousePageFooter companyName={companyName} docTitle={title} docNumber={number} />
      </Page>
    </Document>
  );
}
