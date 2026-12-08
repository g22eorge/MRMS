import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { renderInvoicePdf } from "@/lib/pdf/document-renderers";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { jobId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const repairsOff = await portalSectionDenied(session.org.id, "repairs");
  if (repairsOff) return repairsOff;
  const documentsOff = await portalSectionDenied(session.org.id, "documents");
  if (documentsOff) return documentsOff;

  // Isolation: the repair must belong to this customer + shop, and have an invoice.
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: session.org.id, clientId: session.client.id },
    select: { id: true, invoice: { select: { id: true, status: true } } },
  });
  if (!job) return new Response("Not found", { status: 404 });
  if (!job.invoice || job.invoice.status === "DRAFT" || job.invoice.status === "VOID") return pdfGenerationErrorResponse("No invoice has been issued for this repair yet.", 404);

  // The issued invoice itself, as it was issued: a deposit invoice raised
  // before the repair is ready is listed here, so it must also open
  // (finding 65). Read-only; nothing is written.
  const result = await renderInvoicePdf(session.org.id, job.invoice.id);
  if (!result.ok) return pdfGenerationErrorResponse(result.error, result.status);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
