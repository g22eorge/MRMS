import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";

import { getClientStatement } from "@/lib/commercial/statements";
import { formatEATDocDate, eatDateKey } from "@/lib/date-eat";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { methodWords } from "@/lib/pdf/pdf-text";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { StatementDocument, type StatementDocLine, type StatementPaymentLine } from "@/lib/pdf/StatementDocument";
import { prisma } from "@/lib/prisma";

export type GenerateStatementResult =
  | { ok: true; buffer: Buffer; filename: string; outstanding: number; currency: string }
  | { ok: false; error: string };

/**
 * Statement of account for one client: every invoice and POS sale on the
 * account with its billed/paid/balance, plus headline totals.
 *
 * Reads through getClientStatement so the PDF, the staff client page and the
 * customer portal all quote the same figures rather than three calculations
 * that can drift apart.
 */
export async function generateStatementBuffer(
  orgId: string,
  clientId: string,
  baseCurrency: string,
  branchId?: string | null,
): Promise<GenerateStatementResult> {
  const client = await prisma.client.findFirst({
    where: { id: clientId, orgId },
    select: { id: true, fullName: true, organization: true, phone: true, email: true, address: true, accountNumber: true },
  });
  if (!client) return { ok: false, error: "Client not found" };

  // NB: never call this inside a $transaction — the query escapes it.
  const branding = await getDocumentBrandingSettings(orgId);
  const logoUrl = await resolveInvoiceLogo(orgId);
  const statement = await getClientStatement(orgId, clientId, normalizeCurrency(baseCurrency, "UGX"), branchId);
  const currency = statement.currency;
  const money = (n: number) => formatMoney(n, currency);

  const lines: StatementDocLine[] = statement.lines.map((line) => ({
    type: line.type,
    number: line.number,
    date: formatEATDocDate(line.date),
    status: line.status,
    billed: money(line.billed),
    credited: money(line.credited),
    paid: money(line.paid),
    balance: money(line.balance),
  }));

  // Each payment on the account as a row of its own, against the document it
  // paid. The ledger above already carries the paid figure per document (net
  // of refunds); this is the list a customer checks their own records against.
  // Same account, same rule as the ledger: this business, this client, no
  // voided documents.
  const paymentRows = await prisma.payment.findMany({
    where: {
      orgId,
      // Money in. A refund is a payment row of its own kind and is not one.
      ...CASH_IN_PAYMENT,
      OR: [
        { invoice: { orgId, clientId, status: { not: "VOID" }, ...(branchId ? { branchId } : {}) } },
        { sale: { orgId, clientId, status: { not: "VOID" }, ...(branchId ? { branchId } : {}) } },
      ],
    },
    select: {
      id: true, amount: true, currency: true, method: true, reference: true, receivedAt: true,
      invoice: { select: { invoiceNumber: true } },
      sale: { select: { saleNumber: true } },
    },
    orderBy: { receivedAt: "asc" },
  });
  const payments: StatementPaymentLine[] = paymentRows.map((p) => ({
    id: p.id,
    date: formatEATDocDate(p.receivedAt),
    method: methodWords(p.method),
    reference: p.reference?.trim() || null,
    against: p.invoice?.invoiceNumber ?? p.sale?.saleNumber ?? "",
    amount: formatMoney(p.amount, normalizeCurrency(p.currency, currency)),
  }));

  const first = statement.lines[0]?.date;
  const last = statement.lines[statement.lines.length - 1]?.date;
  const periodLabel = first && last
    ? `${formatEATDocDate(first)} — ${formatEATDocDate(last)}`
    : "No activity yet";

  const issuedAt = new Date();
  // Statements are generated on demand and never persisted, so the reference is
  // derived from the client and the day rather than taken from a sequence.
  const statementNumber = `STMT-${client.id.slice(-6).toUpperCase()}-${eatDateKey(issuedAt).replace(/-/g, "")}`;

  const element = createElement(StatementDocument, {
    branding: {
      companyName: branding.companyName,
      companyAddressLine1: branding.companyAddressLine1,
      companyAddressLine2: branding.companyAddressLine2,
      companyContacts: branding.companyContacts,
      companyEmail: branding.companyEmail,
      companyWebsite: branding.companyWebsite,
      companyTaxId: branding.companyTaxId || null,
      companyLogoUrl: logoUrl,
      footerText: branding.footerText,
      paymentInstructions: branding.paymentInstructions || null,
    },
    statementNumber,
    issuedAt: formatEATDocDate(issuedAt),
    periodLabel,
    client: {
      name: client.fullName,
      organization: client.organization,
      phone: client.phone,
      email: client.email,
      address: client.address,
      accountNumber: client.accountNumber ?? null,
    },
    lines,
    // Only when something is owed; a settled or in-credit account has nothing to age.
    ageing: statement.ageing.total > 0
      ? {
        bands: statement.ageing.bands.map((band) => ({ label: band.label, amount: band.amount ? money(band.amount) : "-" })),
        // Credit on other documents, so the list ends on the balance due.
        credit: statement.ageing.credit > 0 ? money(statement.ageing.credit) : null,
      }
      : null,
    payments,
    totals: {
      billed: money(statement.totals.billed),
      credited: statement.totals.credited ? money(statement.totals.credited) : null,
      paid: money(statement.totals.paid),
      outstanding: money(statement.totals.outstanding),
    },
    isSettled: statement.totals.outstanding <= 0,
    balanceLabel: statement.totals.outstanding < 0 ? "Credit Balance" : "Balance Due",
  });

  const buffer = await renderToBuffer(element as never);
  return {
    ok: true,
    buffer,
    filename: safePdfFilename(`statement-${(client.organization || client.fullName).replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.pdf`),
    outstanding: statement.totals.outstanding,
    currency,
  };
}
