import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { jobId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  // Isolation: the repair must belong to this customer + shop.
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: session.org.id, clientId: session.client.id },
    // The same rule as the portal page: a quotation exists for the client once
    // it has been sent, never while it is a draft or after it is voided.
    select: { id: true, quotations: { where: { status: { notIn: ["DRAFT", "VOID"] } }, select: { id: true }, take: 1 } },
  });
  if (!job) return new Response("Not found", { status: 404 });
  if (job.quotations.length === 0) return pdfGenerationErrorResponse("No quotation has been sent for this repair yet.", 404);

  const result = await generateQuotationBuffer(jobId, session.org.name, "Portal", session.org.id);
  if (!result.ok) return pdfGenerationErrorResponse(result.error, 404);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
