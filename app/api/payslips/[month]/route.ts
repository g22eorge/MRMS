import { NextRequest, NextResponse } from "next/server";

import { branchWhere } from "@/lib/branches/scope";
import { moneyDocumentDenied } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { pdfAttachmentResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { renderPayslipsPdf } from "@/lib/pdf/render-payslips";
import { can } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A month's payslips as one PDF, or one person's with `?slip=`. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ month: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (!pageAdmits("/finance/salaries", user) || !can.exportData(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const moduleOff = await moneyDocumentDenied(orgId, null);
  if (moduleOff) return moduleOff;
  const { month } = await ctx.params;
  const result = await renderPayslipsPdf(orgId, month, {
    currency: org.baseCurrency ?? "UGX",
    slipId: req.nextUrl.searchParams.get("slip"),
    scope: branchWhere(user),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return pdfAttachmentResponse(result.buffer, result.filename, pdfInline(req.nextUrl.searchParams));
}
