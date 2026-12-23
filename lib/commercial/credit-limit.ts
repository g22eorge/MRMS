import { positionAfter, type CreditPosition, type CreditStanding } from "@/lib/commercial/credit-words";
import { formatMoney, roundMoney } from "@/lib/currency";
import { loadReceivableDocuments } from "@/lib/finance/aged-receivables";
import { prisma } from "@/lib/prisma";

/**
 * How much a client may owe (owner, 2026-12-23, ADR-015). A client with no
 * limit is never refused. One with a limit may not be left owing more than it
 * by a new invoice or a till sale on credit, unless an administrator allows it.
 *
 * What they owe is the figure on the aged receivables report.
 */
export { creditLimitMessage } from "@/lib/commercial/credit-words";

/** Null when the client has no limit. */
export async function creditStanding(params: {
  orgId: string;
  baseCurrency: string;
  clientId: string | null | undefined;
  except?: { invoiceId?: string; saleId?: string };
}): Promise<CreditStanding | null> {
  const { orgId, baseCurrency, clientId } = params;
  if (!clientId) return null;
  const client = await prisma.client.findFirst({ where: { id: clientId, orgId }, select: { fullName: true, organization: true, creditLimit: true } });
  if (!client || client.creditLimit == null) return null;
  const documents = await loadReceivableDocuments({ orgId, baseCurrency, clientId, except: params.except });
  return {
    clientName: client.organization || client.fullName,
    limit: client.creditLimit,
    owed: roundMoney(documents.reduce((sum, doc) => sum + doc.owed, 0), baseCurrency),
  };
}

/** Null when the client has no limit or stays within it. */
export async function overCreditLimit(params: {
  orgId: string;
  baseCurrency: string;
  clientId: string | null | undefined;
  /** What the document leaves unpaid, in home currency. */
  adding: number;
  except?: { invoiceId?: string; saleId?: string };
}): Promise<CreditPosition | null> {
  if (!(params.adding > 0)) return null;
  const standing = await creditStanding(params);
  return standing ? positionAfter(standing, roundMoney(params.adding, params.baseCurrency)) : null;
}

/** The line the audit log keeps when an administrator lets one through. */
export function creditAllowedSummary(position: CreditPosition, currency: string, reference: string): string {
  const money = (n: number) => formatMoney(n, currency);
  return `${reference}: ${position.clientName} let ${money(position.over)} over their credit limit of ${money(position.limit)}`;
}
