import type { Prisma } from "@prisma/client";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { amountInWords } from "@/lib/amount-in-words";
import { formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { formatMoney } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import type { DocumentPdfResult } from "@/lib/pdf/document-renderers";
import { PayslipDocument, type PayslipPage } from "@/lib/pdf/PayslipDocument";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { payMonthName } from "@/lib/payroll/months";
import { prisma } from "@/lib/prisma";

type Slip = {
  id: string; name: string; month: string; paidAt: Date; method: string; tin: string | null; nssfNumber: string | null;
  basicPay: number; extraPay: number; extraNote: string | null; paye: number; nssfEmployee: number; nssfEmployer: number;
  advanceTaken: number; netPay: number;
};

/** What one payslip prints. */
export function payslipPage(slip: Slip, currency: string): PayslipPage {
  const money = (n: number) => formatMoney(n, currency);
  const off = (label: string, amount: number) => (amount > 0 ? [{ label, amount: `-${money(amount)}` }] : []);
  return {
    id: slip.id,
    name: slip.name,
    monthName: payMonthName(slip.month),
    paidOn: formatEATDocDate(slip.paidAt),
    method: formatPaymentMethodLabel(slip.method),
    tin: slip.tin,
    nssfNumber: slip.nssfNumber,
    lines: [
      { label: "Pay for the month", amount: money(slip.basicPay) },
      ...(slip.extraPay > 0 ? [{ label: slip.extraNote ? `Extra: ${slip.extraNote}` : "Extra", amount: money(slip.extraPay) }] : []),
      ...off("PAYE", slip.paye),
      ...off("NSSF, 5%", slip.nssfEmployee),
      ...off("Advance already received", slip.advanceTaken),
      { label: "Paid to you", amount: money(slip.netPay), strong: true },
    ],
    net: money(slip.netPay),
    netWords: amountInWords(slip.netPay, currency),
    employerNssf: slip.nssfEmployer > 0 ? money(slip.nssfEmployer) : null,
  };
}

/** A month's payslips, or one of them. Permission stays with the caller, which passes the branch as `scope`. */
export async function renderPayslipsPdf(
  orgId: string,
  month: string,
  opts: { currency: string; slipId: string | null; scope: Prisma.PayslipWhereInput },
): Promise<DocumentPdfResult> {
  const slips = await prisma.payslip.findMany({
    where: { orgId, ...opts.scope, month, undoneAt: null, ...(opts.slipId ? { id: opts.slipId } : {}) },
    orderBy: { name: "asc" },
  });
  if (slips.length === 0) return { ok: false, status: 404, error: "Not found" };
  const [branding, logo] = await Promise.all([getDocumentBrandingSettings(orgId), resolveInvoiceLogo(orgId)]);
  const pdf = await renderToBuffer(createElement(PayslipDocument as never, {
    branding: { ...branding, companyLogoUrl: logo ?? null },
    payslips: slips.map((s) => payslipPage(s, opts.currency)),
  }) as never);
  const who = opts.slipId ? slips[0].name.replace(/\s+/g, "-") : "all";
  return { ok: true, buffer: Buffer.from(pdf), filename: `payslip-${month}-${who}.pdf` };
}
