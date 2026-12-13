import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { NextRequest, NextResponse } from "next/server";

import { moneyDocumentDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { renderDeliveryNotePdf } from "@/lib/pdf/document-renderers";
import { canOpenPage } from "@/lib/nav/page-access";
import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { user, orgId } = await requireOrgSession();
  if (!canOpenPage("/documents/delivery-notes", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  // Staff limited to a branch get that branch's delivery notes only (ADR-012).
  const note = await prisma.deliveryNote.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { invoice: { select: { jobId: true } } } });
  if (!note) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const moduleDenied = await moneyDocumentDenied(orgId, note.invoice?.jobId);
  if (moduleDenied) return moduleDenied;

  const result = await renderDeliveryNotePdf(orgId, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
