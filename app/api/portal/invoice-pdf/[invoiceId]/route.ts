import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { portalDirectInvoiceWhere } from "@/lib/portal/invoices";
import { renderInvoicePdf } from "@/lib/pdf/document-renderers";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** An invoice raised straight to the customer, with no repair behind it. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ invoiceId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { invoiceId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const documentsOff = await portalSectionDenied(session.org.id, "documents");
  if (documentsOff) return documentsOff;

  // Isolation: the invoice must be this customer's, in this shop, and issued.
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, ...portalDirectInvoiceWhere(session.org.id, session.client.id) },
    select: { id: true },
  });
  if (!invoice) return new Response("Not found", { status: 404 });

  const result = await renderInvoicePdf(session.org.id, invoice.id);
  if (!result.ok) return pdfGenerationErrorResponse(result.error, 404);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
