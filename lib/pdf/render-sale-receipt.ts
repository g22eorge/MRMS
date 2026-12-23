import type { Prisma } from "@prisma/client";
import { withSerials } from "@/lib/documents/line-serials";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { CREDIT_NOTE_AMOUNT_SELECT } from "@/lib/commercial/amount-owed";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import type { DocumentPdfResult } from "@/lib/pdf/document-renderers";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { NO_RECEIPT_MESSAGE, saleHasReceipt } from "@/lib/pdf/receipt-settlement";
import { ReceiptTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";

/**
 * The receipt for a point of sale sale. Shared by the sale receipt route and
 * the Claude connector; permission checks stay with the caller, which narrows
 * the lookup with `scope` (a sale of another branch is not found, ADR-012).
 */
export async function renderSaleReceiptPdf(
  orgId: string,
  id: string,
  scope: Prisma.SaleWhereInput = {},
): Promise<DocumentPdfResult> {
  const sale = await prisma.sale.findFirst({
    where: { id, orgId, ...scope },
      select: {
        id: true,
        saleNumber: true,
        name: true,
        status: true,
        currency: true,
        exchangeRateToBase: true,
        subtotal: true,
        discountAmount: true,
        vatAmount: true,
        totalAmount: true,
        paidAmount: true,
        createdAt: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        branch: { select: { name: true } },
        client: { select: { fullName: true, phone: true, organization: true, address: true, accountNumber: true } },
        items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true, serials: { select: { serial: true }, orderBy: { serial: "asc" } } }, orderBy: { createdAt: "asc" } },
      payments: { select: { id: true, amount: true, method: true, reference: true, receivedAt: true, createdBy: { select: { name: true } } }, orderBy: { receivedAt: "asc" } },
        // Who rang the sale up, for "Received by" when no payment names anyone.
        createdBy: { select: { name: true } },
    },
  });

  if (!sale) return { ok: false, status: 404, error: "Not found" };
  // A receipt is for money received. A sale with nothing on it, or nothing
  // paid, has none to print.
  if (!saleHasReceipt(sale)) {
    return { ok: false, status: 409, error: NO_RECEIPT_MESSAGE };
  }

  const [brandingRaw, logoUrl] = await Promise.all([
    getDocumentBrandingSettings(orgId).catch(() => null),
    resolveInvoiceLogo(orgId).catch(() => undefined),
  ]);
  // The document logo isn't part of the stored branding row — resolve it and
  // merge it in so the receipt shows the same logo as invoices/quotes.
  const branding = brandingRaw ? { ...brandingRaw, companyLogoUrl: logoUrl } : brandingRaw;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, baseCurrency: true } }).catch(() => null);
  const templateKey = resolveTemplateKey({
    kind: "RECEIPT",
    requestedKey: (branding as unknown as { receiptTemplateKey?: string | null }).receiptTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const ReceiptDoc = ReceiptTemplateComponent(templateKey);

  try {
    // The serial numbers sold print under the item, for the client's warranty.
    const items = sale.items.map(({ serials, ...item }) => ({
      ...item,
      description: withSerials(item.description, serials.map((unit) => unit.serial)),
    }));
    const element = createElement(ReceiptDoc as never, {
      sale: { ...sale, items },
      branding,
      baseCurrency: org?.baseCurrency,
    });
    const pdf = await renderToBuffer(element as never);
    return { ok: true, buffer: Buffer.from(pdf), filename: safePdfFilename(`receipt-${sale.saleNumber}.pdf`) };
  } catch (error) {
    console.error("[sales-receipt pdf]", error);
    return { ok: false, status: 500, error: "Receipt PDF generation failed" };
  }
}
