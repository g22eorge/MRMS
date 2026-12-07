import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { NextRequest, NextResponse } from "next/server";

import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { renderDeliveryNotePdf } from "@/lib/pdf/document-renderers";
import { canOpenPage } from "@/lib/nav/page-access";
import { prisma } from "@/lib/prisma";
import { branchLimit, branchWhere } from "@/lib/branches/scope";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!canOpenPage("/documents/delivery-notes", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  // Staff limited to a branch get that branch's delivery notes only (ADR-012).
  if (branchLimit(user)) {
    const seen = await prisma.deliveryNote.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { id: true } });
    if (!seen) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const result = await renderDeliveryNotePdf(orgId, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
