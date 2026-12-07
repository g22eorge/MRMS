import { NextRequest, NextResponse } from "next/server";

import { can } from "@/lib/permissions";
import { generateJobCardBuffer } from "@/lib/pdf/generate-job-card";
import { jobPdfErrorStatus, pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { apiModuleDenied } from "@/lib/module-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { id } = await context.params;
  const { session, user, orgId, org: orgCtx } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  const permissionUser = { role: user.role, permissions: user.permissions };

  if (!can.generateJobCards(permissionUser)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // An internal technician may download this for any job in the organisation,
  // not only their own (owner decision, 2026-12-03). The assessment PDF keeps
  // its own-jobs rule. External technicians never pass the role check above.

  // A job of another branch is not found for a branch-limited person (ADR-012).
  if (!(await jobIsVisibleTo(prisma, user, orgId, id))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const logAudit = !orgCtx.access.isSuspended && user.accessMode !== "READ_ONLY";
  const result = await generateJobCardBuffer(
    id,
    user.name,
    user.role,
    logAudit ? session.user.id : undefined,
    orgId,
    // The estimated cost prints only for someone who may see a job's price.
    { logAudit, showPrices: can.viewApprovedCost(permissionUser) },
  );

  if (!result.ok) {
    return pdfGenerationErrorResponse(result.error, jobPdfErrorStatus(result.error));
  }

  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
