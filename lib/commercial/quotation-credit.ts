import { overCreditLimit } from "@/lib/commercial/credit-limit";
import type { CreditPosition } from "@/lib/commercial/credit-words";
import { rowToBase } from "@/lib/currency";
import { prisma } from "@/lib/prisma";

/**
 * Whether invoicing this quotation takes its client over their credit limit
 * (ADR-015). Null when it does not, or when it already has its invoice.
 */
export async function quotationOverCredit(params: { orgId: string; quotationId: string; baseCurrency: string }): Promise<CreditPosition | null> {
  const { orgId, quotationId, baseCurrency } = params;
  const quotation = await prisma.quotation.findFirst({
    where: { id: quotationId, orgId, convertedToInvoiceId: null, jobId: null },
    select: { clientId: true, totalAmount: true, currency: true, exchangeRateToBase: true, lead: { select: { clientId: true, phone: true } } },
  });
  if (!quotation) return null;
  let clientId = quotation.clientId ?? quotation.lead?.clientId ?? null;
  // Converting gives a lead the client with its phone (lib/sales/quotation-acceptance.ts).
  const phone = quotation.lead?.phone?.trim();
  if (!clientId && phone) clientId = (await prisma.client.findFirst({ where: { orgId, phone }, select: { id: true } }))?.id ?? null;
  const adding = rowToBase({ amount: quotation.totalAmount, currency: quotation.currency, exchangeRateToBase: quotation.exchangeRateToBase }, baseCurrency);
  return overCreditLimit({ orgId, baseCurrency, clientId, adding });
}
