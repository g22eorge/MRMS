/**
 * Receipt – Thermal template
 * Mimics 80mm thermal receipt paper: narrow, centre-aligned, text-dense.
 * Great for POS printers.
 */
import { formatEATDocDateTime } from "@/lib/date-eat";
import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import { formatMoney, getAppCurrency, normalizeCurrency } from "@/lib/currency";
import { receiptSettlement, saleReceivedBy } from "@/lib/pdf/receipt-settlement";
import { methodWords, pageOfPages, tidyText } from "@/lib/pdf/pdf-text";
import type { CreditedRow } from "@/lib/commercial/amount-owed";
import { saleCustomerName } from "@/lib/client-name";

type Branding = {
  documentTitle?: string | null; companyName?: string | null; companyContacts?: string | null;
  companyEmail?: string | null; companyWebsite?: string | null; companyTaxId?: string | null;
  companyAddressLine1?: string | null; companyAddressLine2?: string | null;
  vatRatePercent?: number | null;
} | null;

type Sale = {
  saleNumber: string; status: string; createdAt: Date; currency?: string | null;
  name?: string | null;
  branch: { name: string } | null;
  client: { fullName: string; phone: string | null; organization?: string | null; address?: string | null; accountNumber?: string | null } | null;
  subtotal: number; discountAmount: number; vatAmount: number; totalAmount: number; paidAmount: number;
  /** Select these so the balance reflects returns; see lib/pdf/receipt-settlement. */
  exchangeRateToBase?: number | null; creditNotes?: CreditedRow[] | null;
  items: Array<{ id: string; description: string; quantity: number; unitPrice: number; lineTotal: number }>;
  payments: Array<{ id: string; amount: number; method: string; reference: string | null; receivedAt: Date; createdBy?: { name: string | null } | null }>;
  /** Who made the sale: "Received by" when no payment names anyone. */
  createdBy?: { name: string | null } | null;
};

const s = StyleSheet.create({
  // 80mm = 226pt; use explicit padding props (react-pdf doesn't support shorthand strings)
  page:      { paddingTop: 20, paddingBottom: 20, paddingLeft: 14, paddingRight: 14, fontSize: 9, color: "#111", backgroundColor: "#fff" },
  company:   { fontSize: 13, fontWeight: 700, textAlign: "center", marginBottom: 2 },
  line:      { fontSize: 8.2, color: "#444", textAlign: "center", marginBottom: 1 },
  dashedDiv: { borderBottom: "1 dashed #bbb", marginTop: 6, marginBottom: 6 },
  solidDiv:  { borderBottom: "1 solid #333", marginTop: 4, marginBottom: 4 },
  receiptLbl:{ fontSize: 11, fontWeight: 700, textAlign: "center", marginBottom: 3, letterSpacing: 0.5 },
  metaRow:   { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  metaLbl:   { fontSize: 8, color: "#666" },
  metaVal:   { fontSize: 8.5, fontWeight: 600 },
  itemRow:   { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  itemName:  { flex: 1, fontSize: 9, color: "#111" },
  itemQtyAmt:{ flexDirection: "row", gap: 8, alignItems: "center" },
  itemQty:   { fontSize: 8.5, color: "#555" },
  itemAmt:   { fontSize: 9, fontWeight: 600, minWidth: 60, textAlign: "right" },
  totalRow:  { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  totalLbl:  { fontSize: 8.5, color: "#555" },
  totalVal:  { fontSize: 9, fontWeight: 600 },
  grandRow:  { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4, marginBottom: 7 },
  grandLbl:  { fontSize: 12, fontWeight: 700 },
  grandVal:  { fontSize: 13, fontWeight: 700 },
  payLabel:  { fontSize: 8, color: "#666", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 },
  payRow:    { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  payMth:    { fontSize: 8.2, color: "#444", flex: 1 },
  payAmt:    { fontSize: 8.5, fontWeight: 600 },
  thanks:    { textAlign: "center", fontSize: 10, fontWeight: 700, marginTop: 8, marginBottom: 1 },
  website:   { textAlign: "center", fontSize: 7.8, color: "#666", marginBottom: 1 },
  farewell:  { textAlign: "center", fontSize: 7.8, color: "#888" },
});

export function SaleReceiptDocumentThermal({ sale, branding, baseCurrency }: { sale: Sale; branding: Branding; baseCurrency?: string | null }) {
  const currency = normalizeCurrency(sale.currency, getAppCurrency());
  const settle = receiptSettlement(sale, currency, baseCurrency);
  // An estimate that errs long: react-pdf needs the height before it lays the
  // page out, and a receipt cut short would run onto a second ticket.
  const headerLines = [branding?.companyAddressLine1, branding?.companyAddressLine2, branding?.companyContacts, branding?.companyEmail, branding?.companyTaxId, branding?.companyWebsite].filter(Boolean).length;
  const receivedBy = saleReceivedBy(sale);
  const metaRows = 3 + (receivedBy ? 1 : 0) + [sale.client?.phone, sale.client?.address, sale.client?.accountNumber, sale.branch].filter(Boolean).length + (sale.client?.address ? 2 : 0);
  const itemsHeight = sale.items.reduce((h, it) => h + 12 + Math.ceil(it.description.length / 20) * 11, 0);
  const pageHeight = Math.max(
    320,
    250 + headerLines * 11 + metaRows * 13 + itemsHeight + (settle.rows.length + 1) * 13
      + (sale.payments.length > 0 ? 30 + sale.payments.length * 24 : 0),
  );
  return (
    <Document title={`Receipt ${sale.saleNumber}`}>
      {/* 80mm wide, and as long as this receipt needs: a fixed 900pt page fed
          half a metre of blank roll after a two-item sale. */}
      <Page size={{ width: 226, height: pageHeight }} style={s.page}>

        {/* ── Company header ── */}
        <Text style={s.company}>{branding?.companyName || "Store"}</Text>
        {branding?.companyAddressLine1 ? <Text style={s.line}>{branding.companyAddressLine1}</Text> : null}
        {branding?.companyAddressLine2 ? <Text style={s.line}>{branding.companyAddressLine2}</Text> : null}
        {branding?.companyContacts     ? <Text style={s.line}>{branding.companyContacts}</Text>     : null}
        {branding?.companyEmail        ? <Text style={s.line}>{branding.companyEmail}</Text>        : null}
        {/* An 80mm roll has no room for the amount in words, but the TIN is a
            legal requirement on a receipt and fits on one short line. */}
        {branding?.companyTaxId        ? <Text style={s.line}>TIN: {branding.companyTaxId}</Text>     : null}
        {branding?.companyWebsite      ? <Text style={s.line}>{branding.companyWebsite}</Text>      : null}

        <View style={s.dashedDiv} />

        {/* ── Receipt meta ── */}
        <Text style={s.receiptLbl}>Receipt</Text>
        <View style={s.metaRow}><Text style={s.metaLbl}>No.</Text><Text style={s.metaVal}>{sale.saleNumber}</Text></View>
        <View style={s.metaRow}><Text style={s.metaLbl}>Date</Text><Text style={s.metaVal}>{formatEATDocDateTime(sale.createdAt)}</Text></View>
        <View style={s.metaRow}><Text style={s.metaLbl}>Customer</Text><Text style={s.metaVal}>{saleCustomerName(sale, "Walk-in customer")}</Text></View>
        {sale.client?.phone ? <View style={s.metaRow}><Text style={s.metaLbl}>Phone</Text><Text style={s.metaVal}>{sale.client.phone}</Text></View> : null}
        {sale.client?.address ? <View style={s.metaRow}><Text style={s.metaLbl}>Address</Text><Text style={s.metaVal}>{sale.client.address}</Text></View> : null}
        {sale.client?.accountNumber ? <View style={s.metaRow}><Text style={s.metaLbl}>Account</Text><Text style={s.metaVal}>{sale.client.accountNumber}</Text></View> : null}
        {sale.branch        ? <View style={s.metaRow}><Text style={s.metaLbl}>Branch</Text><Text style={s.metaVal}>{sale.branch.name}</Text></View>  : null}
        {receivedBy         ? <View style={s.metaRow}><Text style={s.metaLbl}>Received by</Text><Text style={s.metaVal}>{receivedBy}</Text></View> : null}

        <View style={s.solidDiv} />

        {/* ── Items ── */}
        {sale.items.map((it) => (
          <View style={s.itemRow} key={it.id}>
            <Text style={s.itemName}>{tidyText(it.description)}</Text>
            <View style={s.itemQtyAmt}>
              <Text style={s.itemQty}>×{it.quantity}</Text>
              <Text style={s.itemAmt}>{formatMoney(it.lineTotal, currency)}</Text>
            </View>
          </View>
        ))}

        <View style={s.solidDiv} />

        {/* ── Totals ── */}
        <View style={s.totalRow}><Text style={s.totalLbl}>Subtotal</Text><Text style={s.totalVal}>{formatMoney(sale.subtotal, currency)}</Text></View>
        {sale.discountAmount > 0 ? <View style={s.totalRow}><Text style={s.totalLbl}>Discount</Text><Text style={s.totalVal}>-{formatMoney(sale.discountAmount, currency)}</Text></View> : null}
        {sale.vatAmount > 0       ? <View style={s.totalRow}><Text style={s.totalLbl}>VAT{branding?.vatRatePercent ? ` (${branding.vatRatePercent}%)` : ""}</Text><Text style={s.totalVal}>{formatMoney(sale.vatAmount, currency)}</Text></View>           : null}
        <View style={s.dashedDiv} />
        <View style={s.grandRow}><Text style={s.grandLbl}>Total</Text><Text style={s.grandVal}>{formatMoney(sale.totalAmount, currency)}</Text></View>
        {settle.rows.map((r) => (
          <View style={s.totalRow} key={r.label}><Text style={s.totalLbl}>{r.label}</Text><Text style={s.totalVal}>{r.value}</Text></View>
        ))}
        <View style={s.totalRow}><Text style={s.totalLbl}>{settle.closing.label}</Text>{settle.closing.value ? <Text style={s.totalVal}>{settle.closing.value}</Text> : null}</View>

        {/* ── Payments ── */}
        {sale.payments.length > 0 ? (
          <>
            <View style={s.dashedDiv} />
            <Text style={s.payLabel}>Payment</Text>
            {sale.payments.map((p) => (
              <View style={s.payRow} key={p.id}>
                <Text style={s.payMth}>{methodWords(p.method)}{p.reference ? ` · ${p.reference}` : ""}</Text>
                <Text style={s.payAmt}>{formatMoney(p.amount, currency)}</Text>
              </View>
            ))}
          </>
        ) : null}

        <View style={s.dashedDiv} />

        {/* ── Footer ── */}
        <Text style={s.thanks}>Thank you</Text>
        {branding?.companyWebsite ? <Text style={s.website}>{branding.companyWebsite}</Text> : null}
        <Text style={s.farewell}>Please come again.</Text>
        {/* Only if the estimate of the roll's length fell short and it ran over. */}
        <Text
          fixed
          style={{ position: "absolute", bottom: 6, left: 14, right: 14, textAlign: "center", fontSize: 6.5, color: "#888" }}
          render={({ pageNumber, totalPages }) => pageOfPages(pageNumber, totalPages)}
        />
      </Page>
    </Document>
  );
}
