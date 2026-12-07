/**
 * Statement of Account — house style.
 *
 * A ledger: every billed document on the account, what has been paid against
 * each, and what is still owed. The chrome comes from lib/pdf/house, so a
 * statement reads as the same company's paper as the invoices it summarises.
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import {
  HouseDocHead, HouseLetterhead, HousePageFooter, HouseTopRule,
  DIVIDER, INK, MUTED, SP, companyLetterheadLines, house, softBreaks,
} from "@/lib/pdf/house";
import { tidyText } from "@/lib/pdf/pdf-text";
import { hasValue } from "@/lib/pdf/pdf-utils";

const CRIT = "#B91C1C";

const s = StyleSheet.create({
  colDate: { width: 62 },
  colType: { width: 74 },
  colDoc:  { flex: 1, paddingRight: 10 },
  colAmt:  { width: 84, textAlign: "right" },
  // Four amount columns when credit notes appear; keeps the document column readable.
  colAmtNarrow: { width: 70, textAlign: "right" },

  totalsWrap: { marginLeft: "auto", width: 250 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 },
  totalLabel: { fontSize: 9, color: MUTED },
  totalValue: { fontSize: 9, textAlign: "right" },
  // One strong rule between the arithmetic and its result.
  grandRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", borderTopWidth: 1, borderTopColor: INK, marginTop: 2, paddingTop: 7 },
  grandLabel: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  grandValue: { fontSize: 12, fontFamily: "Helvetica-Bold", textAlign: "right", letterSpacing: -0.3 },
  crit: { color: CRIT },

  // Totals on the right; what is owed by age beside them on the left, so the
  // summary takes no more height than the totals alone.
  summaryRow: { flexDirection: "row", alignItems: "flex-start", marginTop: SP.sm },
  ageWrap: { width: 210 },
  ageRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 0.5 },
  ageHead: { marginBottom: 3, lineHeight: 1 },
  ageLabel: { fontSize: 7.5, lineHeight: 1, color: MUTED },
  ageValue: { fontSize: 7.5, lineHeight: 1, textAlign: "right" },

  // Payments received, each on its own row.
  payWrap: { marginTop: SP.lg },
  colPayDate: { width: 62 },
  colPayMethod: { width: 96 },
  colPayRef: { flex: 1, paddingRight: 10 },
  colPayDoc: { width: 130, paddingRight: 10 },
  colPayAmt: { width: 84, textAlign: "right" },

  // How to pay what is owed.
  payPanel: { marginTop: SP.lg, borderWidth: 1, borderColor: DIVIDER, borderRadius: 3, paddingVertical: 8, paddingHorizontal: 10 },
  payLine: { fontSize: 8.5, color: INK, lineHeight: 1.45 },

  footNote: { marginTop: SP.lg, borderTopWidth: 1, borderTopColor: DIVIDER, paddingTop: SP.sm },
  footNoteText: { fontSize: 7.5, color: MUTED, lineHeight: 1.45 },
});

export type StatementDocLine = {
  type: string;
  number: string;
  date: string;
  status: string;
  billed: string;
  credited: string;
  paid: string;
  balance: string;
};

export type StatementPaymentLine = {
  id: string;
  date: string;
  method: string;
  reference?: string | null;
  /** The invoice or sale number the payment was for. */
  against: string;
  amount: string;
};

export type StatementAgeingBand = { label: string; amount: string };

type Props = {
  branding: {
    companyName: string;
    companyAddressLine1: string;
    companyAddressLine2: string;
    companyContacts: string;
    companyEmail?: string | null;
    companyWebsite?: string | null;
    companyTaxId?: string | null;
    companyLogoUrl?: string | null;
    footerText?: string | null;
    /** The business's bank or mobile-money details, printed at the foot. */
    paymentInstructions?: string | null;
  };
  statementNumber: string;
  issuedAt: string;
  periodLabel: string;
  client: { name: string; organization?: string | null; phone?: string | null; email?: string | null; address?: string | null; accountNumber?: string | null };
  lines: StatementDocLine[];
  /**
   * What is still owed, split by how long overdue (the aged receivables bands).
   * Null or absent when nothing is owed: the table is then left out.
   */
  ageing?: { bands: StatementAgeingBand[]; credit?: string | null } | null;
  /** Each payment received on the account. Left out when there are none. */
  payments?: StatementPaymentLine[] | null;
  /** `credited` is null when nothing on the account was credited: the column is then left out. */
  totals: { billed: string; credited?: string | null; paid: string; outstanding: string };
  /** "Balance Due", or "Credit Balance" when the account is in the customer's favour. */
  balanceLabel?: string;
  /** Drives the red balance styling — never infer this from the formatted string. */
  isSettled: boolean;
};

export function StatementDocument({
  branding, statementNumber, issuedAt, periodLabel, client, lines, ageing, payments, totals, isSettled, balanceLabel = "Balance Due",
}: Props) {
  const showCredited = Boolean(totals.credited);
  const amt = showCredited ? s.colAmtNarrow : s.colAmt;
  const letterhead = companyLetterheadLines({
    companyAddress: [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n"),
    companyPhone: branding.companyContacts,
    companyEmail: branding.companyEmail,
    companyWebsite: branding.companyWebsite,
    companyTaxId: branding.companyTaxId,
  });

  return (
    <Document title={`Statement of Account ${statementNumber}`}>
      <Page size="A4" style={house.page}>
        <HouseTopRule />
        <View style={house.headPad} />

        <View style={house.header}>
          <HouseLetterhead companyName={branding.companyName} companyLogoUrl={branding.companyLogoUrl} lines={letterhead} />
          <HouseDocHead
            docTitle="Statement"
            docNumber={statementNumber}
            cardLabel={balanceLabel}
            cardValue={totals.outstanding}
          />
        </View>

        {/* Whose account, and over what period */}
        <View style={house.band} wrap={false}>
          <View style={house.bandLeft}>
            <Text style={house.label}>Statement For</Text>
            {/* The organisation is the account; the person is the contact on it. */}
            <Text style={house.partyName}>{hasValue(client.organization) ? tidyText(client.organization) : tidyText(client.name)}</Text>
            {hasValue(client.organization) ? <Text style={house.partyAttn}>Attn: {tidyText(client.name)}</Text> : null}
            {hasValue(client.address) ? <Text style={house.partyLine}>{tidyText(client.address)}</Text> : null}
            {hasValue(client.phone) ? <Text style={house.partyLine}>{client.phone}</Text> : null}
            {hasValue(client.email) ? <Text style={house.partyLine}>{client.email}</Text> : null}
            {client.accountNumber ? <Text style={house.partyLine}>Account: {client.accountNumber}</Text> : null}
          </View>
          <View style={house.bandRight}>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Issued</Text>
              <Text style={house.metaValue}>{issuedAt}</Text>
            </View>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Period</Text>
              <Text style={house.metaValue}>{periodLabel}</Text>
            </View>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Documents</Text>
              <Text style={house.metaValue}>{String(lines.length)}</Text>
            </View>
          </View>
        </View>

        {/* The ledger */}
        <View style={{ marginBottom: SP.sm }}>
          {/* Repeats per page: a statement is the document most likely to run long. */}
          <View style={house.tableHead} fixed>
            <Text style={[house.th, s.colDate]}>Date</Text>
            <Text style={[house.th, s.colType]}>Type</Text>
            <Text style={[house.th, s.colDoc]}>Document</Text>
            <Text style={[house.th, amt]}>Billed</Text>
            {showCredited ? <Text style={[house.th, amt]}>Credited</Text> : null}
            <Text style={[house.th, amt]}>Paid</Text>
            <Text style={[house.th, amt]}>Balance</Text>
          </View>

          {lines.map((line, i) => (
            <View
              key={`${line.type}-${line.number}`}
              style={i % 2 === 1 ? [house.tableRow, house.tableRowAlt] : house.tableRow}
              wrap={false}
            >
              <Text style={[house.cellMuted, s.colDate]}>{line.date}</Text>
              <Text style={[house.cellMuted, s.colType]}>{line.type}</Text>
              <Text style={[house.cell, s.colDoc]}>{softBreaks(line.number)}</Text>
              <Text style={[house.cell, amt]}>{line.billed}</Text>
              {showCredited ? <Text style={[house.cellMuted, amt]}>{line.credited}</Text> : null}
              <Text style={[house.cellMuted, amt]}>{line.paid}</Text>
              <Text style={[house.cellStrong, amt]}>{line.balance}</Text>
            </View>
          ))}

          {lines.length === 0 ? (
            <View style={house.emptyRow}>
              <Text style={house.emptyText}>No invoices or sales on this account yet.</Text>
            </View>
          ) : null}
        </View>

        <View style={s.summaryRow} wrap={false}>
          {/* What is still owed, by how long overdue: shown only when something is owed */}
          {ageing && ageing.bands.length > 0 ? (
            <View style={s.ageWrap}>
              <Text style={[house.sectionLabel, s.ageHead]}>Still owed, by how long overdue</Text>
              {ageing.bands.map((band) => (
                <View key={band.label} style={s.ageRow}>
                  <Text style={s.ageLabel}>{band.label}</Text>
                  <Text style={s.ageValue}>{band.amount}</Text>
                </View>
              ))}
              {/* Credit on other documents: the list then ends on the balance due. */}
              {ageing.credit ? (
                <View style={s.ageRow}>
                  <Text style={s.ageLabel}>Less credit held</Text>
                  <Text style={s.ageValue}>-{ageing.credit}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={s.totalsWrap}>
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Total billed</Text>
              <Text style={s.totalValue}>{totals.billed}</Text>
            </View>
            {showCredited ? (
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>Total credited</Text>
                <Text style={s.totalValue}>{totals.credited}</Text>
              </View>
            ) : null}
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Total paid</Text>
              <Text style={s.totalValue}>{totals.paid}</Text>
            </View>
            <View style={s.grandRow}>
              <Text style={s.grandLabel}>{balanceLabel}</Text>
              <Text style={[s.grandValue, isSettled ? {} : s.crit]}>{totals.outstanding}</Text>
            </View>
          </View>
        </View>

        {/* Payments received, each its own row */}
        {payments && payments.length > 0 ? (
          <View style={s.payWrap}>
            <Text style={house.sectionLabel}>Payments received</Text>
            {/* Not pinned: the ledger's heading above already repeats on each page. */}
            <View style={house.tableHead}>
              <Text style={[house.th, s.colPayDate]}>Date</Text>
              <Text style={[house.th, s.colPayMethod]}>Method</Text>
              <Text style={[house.th, s.colPayRef]}>Reference</Text>
              <Text style={[house.th, s.colPayDoc]}>For</Text>
              <Text style={[house.th, s.colPayAmt]}>Amount</Text>
            </View>
            {payments.map((p, i) => (
              <View key={p.id} style={i % 2 === 1 ? [house.tableRow, house.tableRowAlt] : house.tableRow} wrap={false}>
                <Text style={[house.cellMuted, s.colPayDate]}>{p.date}</Text>
                <Text style={[house.cellMuted, s.colPayMethod]}>{p.method}</Text>
                <Text style={[house.cellMuted, s.colPayRef]}>{softBreaks(tidyText(p.reference))}</Text>
                <Text style={[house.cell, s.colPayDoc]}>{softBreaks(p.against)}</Text>
                <Text style={[house.cellStrong, s.colPayAmt]}>{p.amount}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* How to pay: the business's own payment details */}
        {hasValue(branding.paymentInstructions) ? (
          <View style={s.payPanel} wrap={false}>
            <Text style={house.sectionLabel}>Payment details</Text>
            {(branding.paymentInstructions as string).split("\n").map((l) => l.trim()).filter(Boolean).map((line, i) => (
              <Text key={i} style={s.payLine}>{line}</Text>
            ))}
          </View>
        ) : null}

        {branding.footerText ? (
          <View style={s.footNote} wrap={false}>
            <Text style={s.footNoteText}>{branding.footerText}</Text>
          </View>
        ) : null}

        <HousePageFooter companyName={branding.companyName} docTitle="Statement" docNumber={statementNumber} />
      </Page>
    </Document>
  );
}
