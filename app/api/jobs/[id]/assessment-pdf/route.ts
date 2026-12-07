import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { generateAssessmentBuffer } from "@/lib/pdf/generate-assessment";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { apiModuleDenied } from "@/lib/module-access";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { id } = await ctx.params;
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  // The assessment PDF carries client pricing — never for external technicians,
  // and internal technicians only for jobs assigned to them.
  if (user.role === "TECHNICIAN_EXTERNAL") return new Response("Forbidden", { status: 403 });
  if (user.role === "TECHNICIAN_INTERNAL") {
    const owns = await prisma.job.findFirst({ where: { id, orgId, assignedToId: user.id }, select: { id: true } });
    if (!owns) return new Response("Forbidden", { status: 403 });
  }

  // A job of another branch is not found for a branch-limited person (ADR-012).
  if (!(await jobIsVisibleTo(prisma, user, orgId, id))) return new Response("Not found", { status: 404 });

  const result = await generateAssessmentBuffer({ orgId, jobId: id });
  if (!result.ok) return pdfGenerationErrorResponse(result.error, 404);
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
