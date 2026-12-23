/**
 * Payslips, house style: one page a person. What was earned, what came off it
 * and what was handed over, as recorded when it was paid (ADR-017).
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import {
  AmountInWordsLine, HouseDocHead, HouseLetterhead, HousePageFooter, HouseTopRule, SP, companyLetterheadLines, house,
} from "@/lib/pdf/house";
import { tidyText } from "@/lib/pdf/pdf-text";

const s = StyleSheet.create({
  what: { flex: 1, paddingRight: 10 },
  amount: { width: 110, textAlign: "right" },
  foot: { marginTop: SP.md },
});

export type PayslipPage = {
  id: string;
  name: string;
  monthName: string;
  paidOn: string;
  method: string;
  tin: string | null;
  nssfNumber: string | null;
  /** Each earning and deduction, already formatted; a deduction starts with "-". */
  lines: { label: string; amount: string; strong?: boolean }[];
  net: string;
  netWords: string;
  /** What the business pays NSSF on top, or null. */
  employerNssf: string | null;
};

type Props = {
  branding: {
    companyName: string; companyAddressLine1: string; companyAddressLine2: string; companyContacts: string;
    companyEmail?: string | null; companyWebsite?: string | null; companyTaxId?: string | null; companyLogoUrl?: string | null;
  };
  payslips: PayslipPage[];
};

export function PayslipDocument({ branding, payslips }: Props) {
  const letterhead = companyLetterheadLines({
    companyAddress: [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n"),
    companyPhone: branding.companyContacts,
    companyEmail: branding.companyEmail,
    companyWebsite: branding.companyWebsite,
    companyTaxId: branding.companyTaxId,
  });
  const meta = (p: PayslipPage) => [
    ["Month", p.monthName], ["Paid on", p.paidOn], ["Payment method", p.method],
  ];

  return (
    <Document title="Payslips">
      {payslips.map((p) => (
        <Page key={p.id} size="A4" style={house.page}>
          <HouseTopRule />
          <View style={house.headPad} />
          <View style={house.header}>
            <HouseLetterhead companyName={branding.companyName} companyLogoUrl={branding.companyLogoUrl} lines={letterhead} />
            <HouseDocHead docTitle="Payslip" docNumber={p.monthName} cardLabel="Paid" cardValue={p.net} />
          </View>

          <View style={house.band} wrap={false}>
            <View style={house.bandLeft}>
              <Text style={house.label}>Paid to</Text>
              <Text style={house.partyName}>{tidyText(p.name)}</Text>
              {p.tin ? <Text style={house.partyLine}>TIN: {p.tin}</Text> : null}
              {p.nssfNumber ? <Text style={house.partyLine}>NSSF number: {p.nssfNumber}</Text> : null}
            </View>
            <View style={house.bandRight}>
              {meta(p).map(([name, value]) => (
                <View key={name} style={house.metaRow}>
                  <Text style={house.metaLabel}>{name}</Text>
                  <Text style={house.metaValue}>{value}</Text>
                </View>
              ))}
            </View>
          </View>

          <View style={house.tableHead}>
            <Text style={[house.th, s.what]}>Description</Text>
            <Text style={[house.th, s.amount]}>Amount</Text>
          </View>
          {p.lines.map((line, i) => (
            <View key={i} style={i % 2 === 1 ? [house.tableRow, house.tableRowAlt] : house.tableRow} wrap={false}>
              <Text style={[line.strong ? house.cellStrong : house.cell, s.what]}>{tidyText(line.label)}</Text>
              <Text style={[line.strong ? house.cellStrong : house.cell, s.amount]}>{line.amount}</Text>
            </View>
          ))}

          <View style={s.foot}>
            <AmountInWordsLine value={p.netWords} />
            {p.employerNssf ? (
              <Text style={house.cellMuted}>{tidyText(branding.companyName)} also pays {p.employerNssf} to NSSF for you.</Text>
            ) : null}
          </View>
          <HousePageFooter companyName={branding.companyName} docTitle="Payslip" docNumber={p.monthName} counted={false} />
        </Page>
      ))}
    </Document>
  );
}
