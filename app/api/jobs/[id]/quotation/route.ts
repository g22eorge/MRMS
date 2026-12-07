import { NextRequest, NextResponse } from "next/server";

import { can } from "@/lib/permissions";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { issueJobQuotation } from "@/lib/commercial/job-quotation";
import { jobPdfErrorStatus, pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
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

  // A quotation carries client details and prices: never an external technician,
  // whatever extra permissions the account holds.
  if (user.role === "TECHNICIAN_EXTERNAL") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (
    !(
      ["ADMIN", "OPS", "TECHNICIAN_INTERNAL"].includes(user.role) ||
      can.viewFinancials(permissionUser) ||
      can.approveInvoices(permissionUser)
    )
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // An internal technician may download this for any job in the organisation,
  // not only their own (owner decision, 2026-12-03). The assessment PDF keeps
  // its own-jobs rule. External technicians never pass the role check above.

  // A job of another branch is not found for a branch-limited person (ADR-012).
  if (!(await jobIsVisibleTo(prisma, user, orgId, id))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isReadOnly = orgCtx.access.isSuspended || user.accessMode === "READ_ONLY";
  if (isReadOnly) {
    const existing = await prisma.job.findFirst({
      where: { id, orgId },
      select: { quotedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (!existing.quotedAt) {
      return NextResponse.json(
        { error: "Workspace is read-only. Generating new quotations is disabled until billing is restored." },
        { status: 402 },
      );
    }
  }

  // A staff download issues the quotation (number, quoted date); a read-only
  // workspace only renders what is already there.
  if (!isReadOnly) {
    const issued = await issueJobQuotation({ orgId, jobId: id, actorUserId: session.user.id });
    if (!issued.ok) return pdfGenerationErrorResponse(issued.error, jobPdfErrorStatus(issued.error));
  }
  const result = await generateQuotationBuffer(id, user.name, user.role, orgId);

  if (!result.ok) {
    return pdfGenerationErrorResponse(result.error, jobPdfErrorStatus(result.error));
  }

  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
