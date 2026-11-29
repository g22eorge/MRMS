import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { ReceiptTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { apiModuleDenied } from "@/lib/module-access";
import { CREDIT_NOTE_AMOUNT_SELECT } from "@/lib/commercial/amount-owed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const inline = req.nextUrl.searchParams.get("inline") !== "0";
  const { id } = await context.params;
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "POS");
  if (moduleDenied) return moduleDenied;
  if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sale = await prisma.sale.findFirst({
    where: { id, orgId },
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
        items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
      payments: { select: { id: true, amount: true, method: true, reference: true, receivedAt: true }, orderBy: { receivedAt: "asc" } },
    },
  });

  if (!sale) return NextResponse.json({ error: "Not found" }, { status: 404 });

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
    const element = createElement(ReceiptDoc as never, {
      sale,
      branding,
      baseCurrency: org?.baseCurrency,
    });
    const pdf = await renderToBuffer(element as never);
    return new Response(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename="receipt-${sale.saleNumber}.pdf"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown PDF generation error";
    return NextResponse.json({ error: `Receipt PDF generation failed: ${message}` }, { status: 500 });
  }
}
