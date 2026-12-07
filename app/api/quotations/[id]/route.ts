import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { NextRequest, NextResponse } from "next/server";

import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { renderQuotationPdf } from "@/lib/pdf/document-renderers";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { branchLimit, branchWhere } from "@/lib/branches/scope";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { id } = await context.params;
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!can.createQuotations(user) && !can.viewAllSales(user) && !can.viewFinancials(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Staff limited to a branch get that branch's quotations only (ADR-012).
  if (branchLimit(user)) {
    const seen = await prisma.quotation.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { id: true } });
    if (!seen) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const result = await renderQuotationPdf(orgId, id, {
    createdById: !can.viewAllSales(user) && !can.viewFinancials(user) ? user.id : null,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
