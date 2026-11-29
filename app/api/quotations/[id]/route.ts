import { NextRequest, NextResponse } from "next/server";

import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { renderQuotationPdf } from "@/lib/pdf/document-renderers";
import { can } from "@/lib/permissions";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const inline = req.nextUrl.searchParams.get("inline") === "1";
  const { id } = await context.params;
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!can.createQuotations(user) && !can.viewAllSales(user) && !can.viewFinancials(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const result = await renderQuotationPdf(orgId, id, {
    createdById: !can.viewAllSales(user) && !can.viewFinancials(user) ? user.id : null,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return new Response(new Blob([new Uint8Array(result.buffer)], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${result.filename}"`,
    },
  });
}
