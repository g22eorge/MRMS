import { NextRequest, NextResponse } from "next/server";

import { branchWhere } from "@/lib/branches/scope";
import { apiModuleDenied } from "@/lib/module-access";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { renderSaleReceiptPdf } from "@/lib/pdf/render-sale-receipt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { id } = await context.params;
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "POS");
  if (moduleDenied) return moduleDenied;
  if (!canOpenPage("/pos", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // A sale of another branch is "not found" (ADR-012).
  const result = await renderSaleReceiptPdf(orgId, id, branchWhere(user));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
