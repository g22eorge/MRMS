/**
 * Job Card — house style.
 *
 * The workshop's intake record, and the one document a customer signs before
 * anything is opened up. So it has to be legible at a counter and unambiguous
 * afterwards: what came in, what was on it, what the customer said was wrong,
 * and what we found. The chrome comes from lib/pdf/house.
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import {
  HouseDocHead, HouseLetterhead, HousePageFooter, HouseTopRule,
  DIVIDER, INK, MUTED, PANEL, SP, companyLetterheadLines, house, softBreaks,
} from "@/lib/pdf/house";
import { methodWords, tidyText } from "@/lib/pdf/pdf-text";
import { hasValue } from "@/lib/pdf/pdf-utils";

const s = StyleSheet.create({
  grid2: { flexDirection: "row", gap: SP.lg, marginBottom: SP.md },
  col: { flex: 1 },
  section: { marginBottom: SP.md },

  // Label/value rows. Hairline under each so a handwritten correction has a
  // line to sit on, which is how these get used in practice.
  fieldRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: DIVIDER, paddingVertical: 5 },
  fieldLabel: { width: 78, fontSize: 8.5, color: MUTED },
  fieldValue: { flex: 1, fontSize: 8.5, fontFamily: "Helvetica-Bold" },

  // Accessories. A ticked box has to read as ticked from across a counter, so
  // it is a filled square with a clear border rather than a tint.
  checkGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
  checkItem: { flexDirection: "row", alignItems: "center", gap: 5, width: "33%", marginBottom: 6 },
  checkBox: { width: 9, height: 9, borderWidth: 1, borderColor: "#94A3B8", borderRadius: 1.5 },
  checkBoxOn: { backgroundColor: INK, borderColor: INK },
  checkLabel: { fontSize: 8, color: MUTED },
  checkLabelOn: { fontSize: 8, color: INK, fontFamily: "Helvetica-Bold" },

  // Free-text areas keep a panel so the block is obviously a written statement
  // rather than a field we filled in.
  contentBox: { backgroundColor: PANEL, borderRadius: 3, padding: 10, minHeight: 42 },
  contentText: { fontSize: 8.5, lineHeight: 1.5 },

  sigWrap: { marginTop: SP.lg, borderTopWidth: 1, borderTopColor: DIVIDER, paddingTop: SP.md },
  sigRow: { flexDirection: "row", gap: SP.xl },
  sigCol: { flex: 1 },
  sigLine: { borderBottomWidth: 1, borderBottomColor: INK, marginTop: 30, marginBottom: 5 },
  sigLabel: { fontSize: 7.5, color: MUTED },

  noteText: { fontSize: 8, color: MUTED, lineHeight: 1.45 },

  // Collection terms and the hand-written screen lock, side by side.
  termsRow: { flexDirection: "row", gap: SP.lg, marginBottom: SP.sm },
  termLine: { fontSize: 8, color: INK, lineHeight: 1.45 },
  lockLabel: { fontSize: 8.5, color: MUTED },
  lockRule: { borderBottomWidth: 1, borderBottomColor: INK, marginTop: 16 },
  trackText: { fontSize: 8, color: MUTED, marginTop: SP.sm },
  // The business's footer line ("Powered by ...") is the last thing on the card.
  closing: { marginTop: SP.md, fontSize: 7.5, color: MUTED, textAlign: "center" },
});

type Props = {
  companyName: string;
  companyTagline?: string;
  companyAddressLine1: string;
  companyAddressLine2: string;
  companyContacts: string;
  companyEmail?: string;
  companyWebsite?: string;
  companyLogoUrl?: string;
  documentNumber: string;
  dateIssued: string;
  repairId: string;
  preparedByName: string;
  preparedByRole: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  clientOrganization: string;
  clientAddress?: string | null;
  clientAccountNumber?: string | null;
  deviceType: string;
  deviceLabel: string;
  serialOrImei: string;
  accessories: string;
  physicalCondition: string;
  customerIssue: string;
  diagnosisSummary: string;
  partsNeeded: string;
  technicianNotes: string;
  status: string;
  footerText: string;
  signatureCompanyLabel: string;
  signatureClientLabel: string;
  statusQrDataUrl?: string;
  /** Pre-formatted, and only passed for someone who may see prices. */
  estimatedCost?: string | null;
  /** The promised time, or the timeline as written. */
  expectedBy?: string | null;
  collectionTerms?: string[] | null;
  /** The public tracking page for this job, printed as text. */
  trackingUrl?: string | null;
  /**
   * A business with a trade (lib/trades): its words, and the answers given at
   * intake printed in place of the device fields and accessory checklist.
   */
  trade?: {
    item: string;
    worker: string;
    rows: { label: string; value: string }[];
  } | null;
};

const DEVICE_CHECKLIST = [
  "Power cable", "Back cover", "Battery", "SIM card", "Memory card",
  "Charger", "Earphones", "Screen protector", "Case or cover",
];

const has = (v?: string | null) => hasValue(v);
const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
// An empty field stays empty: the row keeps its rule, so it can be filled in
// by hand at the counter, and no placeholder is printed in it.
const orBlank = (v?: string | null) => (has(v) ? tidyText(v) : "");

export function EagleInfoJobCardDocument(props: Props) {
  const letterhead = companyLetterheadLines({
    companyAddress: [props.companyAddressLine1, props.companyAddressLine2].filter(Boolean).join("\n"),
    companyPhone: props.companyContacts,
    companyEmail: props.companyEmail,
    companyWebsite: props.companyWebsite,
  });

  const accList = (has(props.accessories) ? props.accessories : "")
    .split(/,|;|\n/).map((x) => x.trim()).filter(Boolean);

  const diagnosis = [
    has(props.diagnosisSummary) ? props.diagnosisSummary : "",
    has(props.partsNeeded) ? `Parts: ${props.partsNeeded}` : "",
  ].filter(Boolean).join("\n");
  const organization = has(props.clientOrganization) ? tidyText(props.clientOrganization) : "";
  const terms = (props.collectionTerms ?? []).filter((line) => has(line));
  const trade = props.trade ?? null;
  // The intake answers, then the condition when one was noted, in two
  // columns. A printer's order has no condition to report.
  const tradeRows = trade
    ? [
        ...trade.rows.map((r) => ({ label: r.label, value: orBlank(r.value) })),
        ...(has(props.physicalCondition) ? [{ label: "Condition", value: props.physicalCondition }] : []),
      ]
    : [];
  const tradeHalf = Math.ceil(tradeRows.length / 2);

  return (
    <Document title={`Job card ${props.documentNumber}`}>
      <Page size="A4" style={house.page}>
        <HouseTopRule />
        <View style={house.headPad} />

        <View style={house.header}>
          <HouseLetterhead companyName={props.companyName} companyLogoUrl={props.companyLogoUrl} lines={letterhead} />
          <HouseDocHead
            docTitle="Job card"
            docNumber={props.documentNumber}
            cardLabel="Status"
            cardValue={methodWords(props.status)}
            cardIsText
          />
        </View>

        {/* Whose device, and when it came in */}
        <View style={house.band} wrap={false}>
          <View style={house.bandLeft}>
            <Text style={house.label}>Client</Text>
            {/* The organisation is the account; the person is the contact on it. */}
            <Text style={house.partyName}>{organization || tidyText(props.clientName)}</Text>
            {organization ? <Text style={house.partyAttn}>Attn: {tidyText(props.clientName)}</Text> : null}
            {has(props.clientPhone) ? <Text style={house.partyLine}>{props.clientPhone}</Text> : null}
            {has(props.clientEmail) ? <Text style={house.partyLine}>{props.clientEmail}</Text> : null}
            {has(props.clientAddress) ? <Text style={house.partyLine}>{tidyText(props.clientAddress)}</Text> : null}
          </View>
          <View style={house.bandRight}>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Received</Text>
              <Text style={house.metaValue}>{props.dateIssued}</Text>
            </View>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Job number</Text>
              <Text style={house.metaValue}>{props.repairId}</Text>
            </View>
            <View style={house.metaRow}>
              <Text style={house.metaLabel}>Received by</Text>
              <Text style={house.metaValue}>{props.preparedByName}</Text>
            </View>
            {has(props.expectedBy) ? (
              <View style={house.metaRow}>
                <Text style={house.metaLabel}>Expected by</Text>
                <Text style={house.metaValue}>{props.expectedBy}</Text>
              </View>
            ) : null}
            {has(props.estimatedCost) ? (
              <View style={house.metaRow}>
                <Text style={house.metaLabel}>Estimated cost</Text>
                <Text style={house.metaValue}>{props.estimatedCost}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* What came in */}
        {trade ? (
          <View style={s.section}>
            <Text style={house.sectionLabel}>{capitalise(trade.item)}</Text>
            <View style={s.grid2}>
              {[tradeRows.slice(0, tradeHalf), tradeRows.slice(tradeHalf)].map((rows, c) => (
                <View key={c} style={s.col}>
                  {rows.map((r, i) => (
                    <View key={i} style={s.fieldRow}>
                      <Text style={s.fieldLabel}>{r.label}</Text>
                      <Text style={s.fieldValue}>{r.value}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        ) : (
        <View style={s.grid2}>
          <View style={s.col}>
            <Text style={house.sectionLabel}>Device</Text>
            {[
              { label: "Type", value: orBlank(props.deviceType) },
              { label: "Brand and model", value: orBlank(props.deviceLabel) },
              { label: "Serial or IMEI", value: orBlank(props.serialOrImei) },
              { label: "Condition", value: orBlank(props.physicalCondition) },
            ].map((r, i) => (
              <View key={i} style={s.fieldRow}>
                <Text style={s.fieldLabel}>{r.label}</Text>
                <Text style={s.fieldValue}>{r.value}</Text>
              </View>
            ))}
          </View>
          <View style={s.col}>
            <Text style={house.sectionLabel}>Accessories received</Text>
            <View style={s.checkGrid}>
              {DEVICE_CHECKLIST.map((item) => {
                const checked = accList.some((a) => a.toLowerCase().includes(item.toLowerCase()));
                return (
                  <View key={item} style={s.checkItem}>
                    <View style={checked ? [s.checkBox, s.checkBoxOn] : s.checkBox} />
                    <Text style={checked ? s.checkLabelOn : s.checkLabel}>{item}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
        )}

        {/* What is wrong with it, said twice: by the customer, then by us */}
        <View style={s.grid2}>
          <View style={s.col}>
            <Text style={house.sectionLabel}>{trade ? "Client instructions" : "Reported by Customer"}</Text>
            <View style={s.contentBox}>
              <Text style={s.contentText}>{orBlank(props.customerIssue)}</Text>
            </View>
          </View>
          <View style={s.col}>
            <Text style={house.sectionLabel}>{trade ? "Work notes and materials" : "Diagnosis and parts needed"}</Text>
            <View style={s.contentBox}>
              <Text style={s.contentText}>{diagnosis}</Text>
            </View>
          </View>
        </View>

        {has(props.technicianNotes) ? (
          <View style={s.section} wrap={false}>
            <Text style={house.sectionLabel}>{trade ? `${capitalise(trade.worker)} notes` : "Technician notes"}</Text>
            <View style={s.contentBox}>
              <Text style={s.contentText}>{props.technicianNotes}</Text>
            </View>
          </View>
        ) : null}

        {/* Signatures stay whole; a rule stranded on its own page signs nothing. */}
        <View style={s.sigWrap} wrap={false}>
          <View style={s.termsRow}>
            <View style={s.col}>
              <Text style={house.sectionLabel}>Collection terms</Text>
              {terms.map((line, i) => <Text key={i} style={s.termLine}>{line}</Text>)}
            </View>
            {trade ? null : (
              <View style={s.col}>
                {/* Written by hand, and only if the client chooses to share it. */}
                <Text style={s.lockLabel}>Screen lock (if shared):</Text>
                <View style={s.lockRule} />
              </View>
            )}
          </View>
          <View style={s.sigRow}>
            <View style={s.sigCol}>
              <View style={s.sigLine} />
              <Text style={s.sigLabel}>{props.signatureCompanyLabel || "Authorised signatory"}</Text>
            </View>
            <View style={s.sigCol}>
              <View style={s.sigLine} />
              <Text style={s.sigLabel}>{props.signatureClientLabel || "Client signature"}</Text>
            </View>
          </View>
          {has(props.trackingUrl) ? (
            <Text style={s.trackText}>{trade ? "Follow this job online:" : "Follow this repair online:"} {softBreaks(props.trackingUrl)}</Text>
          ) : null}
          {/* Below the signatures: it is not something the client signs under. */}
          {has(props.footerText) ? <Text style={s.closing}>{tidyText(props.footerText)}</Text> : null}
        </View>

        <HousePageFooter companyName={props.companyName} docTitle="Job card" docNumber={props.documentNumber} />
      </Page>
    </Document>
  );
}
