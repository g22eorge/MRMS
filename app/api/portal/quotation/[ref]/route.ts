import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { renderQuotationPdf } from "@/lib/pdf/document-renderers";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A customer's quotation as a PDF: the quotation itself, its own lines and
 * totals, not the job's bill (owner 2026-12-08).
 *
 * `ref` is the quotation's id. Links shared before this carried the repair's
 * id; those still open, with the newest quotation sent for that repair.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ ref: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { ref } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const documentsOff = await portalSectionDenied(session.org.id, "documents");
  if (documentsOff) return documentsOff;

  // Isolation: this shop, and this customer's own quotation or one for their
  // repair. Sent ones only, never a draft or a voided one, as the portal lists them.
  const quotation = await prisma.quotation.findFirst({
    where: {
      orgId: session.org.id,
      status: { notIn: ["DRAFT", "VOID"] },
      OR: [{ id: ref }, { jobId: ref }],
      AND: [{ OR: [{ clientId: session.client.id }, { job: { clientId: session.client.id } }] }],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!quotation) return pdfGenerationErrorResponse("No quotation has been sent for this yet.", 404);

  const result = await renderQuotationPdf(session.org.id, quotation.id);
  if (!result.ok) return pdfGenerationErrorResponse(result.error, result.status);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
