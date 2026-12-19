import { NextRequest, NextResponse } from "next/server";

import { branchWhere } from "@/lib/branches/scope";
import { moneyDocumentDenied } from "@/lib/module-access";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { pdfInline, pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { renderPaymentReceiptPdf } from "@/lib/pdf/render-payment-receipt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { user, orgId, org } = await requireOrgSession();
  if (!canOpenPage("/documents/receipts", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;

  const result = await renderPaymentReceiptPdf(orgId, id, {
    baseCurrency: org.baseCurrency,
    receivedByFallback: user.name,
    scope: { ...branchWhere(user), ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) },
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const moduleOff = await moneyDocumentDenied(orgId, result.jobId);
  if (moduleOff) return moduleOff;
  return pdfAttachmentResponse(result.buffer, result.filename, inline);
}
