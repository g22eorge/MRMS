import { NextRequest, NextResponse } from "next/server";

import { can } from "@/lib/permissions";
import { generateInvoiceBuffer } from "@/lib/pdf/generate-invoice";
import { INVOICE_NOT_READY, issueJobInvoiceForDocument } from "@/lib/commercial/job-invoice";
import { jobPdfErrorStatus, pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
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
  if (!(["ADMIN", "OPS"].includes(user.role) || can.approveInvoices(user))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // A job of another branch is not found for a branch-limited person (ADR-012).
  if (!(await jobIsVisibleTo(prisma, user, orgId, id))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isReadOnly = orgCtx.access.isSuspended || user.accessMode === "READ_ONLY";
  if (isReadOnly) {
    const existing = await prisma.job.findFirst({
      where: { id, orgId },
      select: { invoiceNumber: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (!existing.invoiceNumber) {
      return NextResponse.json(
        { error: "Workspace is read-only. Generating new invoices is disabled until billing is restored." },
        { status: 402 },
      );
    }
  } else {
    try {
      assertOrgCanMutate({
        access: orgCtx.access,
        userRole: user.role,
        userAccessMode: user.accessMode,
        kind: "GENERAL",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Workspace is read-only.";
      return NextResponse.json({ error: message }, { status: 403 });
    }
  }

  // Downloading issues the invoice, so a downloaded invoice is in receivables
  // and on the client's statement. A read-only workspace only previews it.
  // A deposit issues the invoice before the job is ready; that one is shown
  // as it stands, and generateInvoiceBuffer refuses a job with none.
  if (!isReadOnly) {
    const issued = await issueJobInvoiceForDocument({ orgId, jobId: id, actorUserId: session.user.id });
    if (!issued.ok && issued.error !== INVOICE_NOT_READY) {
      return pdfGenerationErrorResponse(issued.error, jobPdfErrorStatus(issued.error));
    }
  }
  const result = await generateInvoiceBuffer(id, user.name, user.role, orgId);

  if (!result.ok) {
    return pdfGenerationErrorResponse(result.error, jobPdfErrorStatus(result.error));
  }

  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
