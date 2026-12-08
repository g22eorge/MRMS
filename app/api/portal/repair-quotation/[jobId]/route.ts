import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The repair quotation the shop sent for a client's job, as the PDF staff
 * send (finding 60). Only once it has been issued; read-only.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { jobId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const repairsOff = await portalSectionDenied(session.org.id, "repairs");
  if (repairsOff) return repairsOff;

  // Isolation: this shop, this customer's repair, and a quotation actually sent.
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: session.org.id, clientId: session.client.id, quotedAt: { not: null }, quotationNumber: { not: null } },
    select: { id: true },
  });
  if (!job) return pdfGenerationErrorResponse("No quotation has been sent for this repair yet.", 404);

  const result = await generateQuotationBuffer(job.id, session.org.name, "Client portal", session.org.id);
  if (!result.ok) return pdfGenerationErrorResponse(result.error, 404);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
