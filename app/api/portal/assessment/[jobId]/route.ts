import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { generateAssessmentBuffer } from "@/lib/pdf/generate-assessment";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ jobId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { jobId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const repairsOff = await portalSectionDenied(session.org.id, "repairs");
  if (repairsOff) return repairsOff;

  // Isolation: the repair must belong to this customer + shop.
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: session.org.id, clientId: session.client.id },
    select: { id: true },
  });
  if (!job) return new Response("Not found", { status: 404 });

  const result = await generateAssessmentBuffer({ orgId: session.org.id, jobId, requireClientVisible: true });
  if (!result.ok) return pdfGenerationErrorResponse(result.error, 404);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
