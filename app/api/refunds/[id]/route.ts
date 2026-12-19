import { NextRequest, NextResponse } from "next/server";

import { branchWhere } from "@/lib/branches/scope";
import { moneyDocumentDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { renderRefundPdf } from "@/lib/pdf/render-refund";
import { can } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { user, orgId } = await requireOrgSession();
  if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  const result = await renderRefundPdf(orgId, id, branchWhere(user));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const moduleDenied = await moneyDocumentDenied(orgId, result.jobId);
  if (moduleDenied) return moduleDenied;
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
