import { NextRequest, NextResponse } from "next/server";

import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { renderDeliveryNotePdf } from "@/lib/pdf/document-renderers";
import { canOpenPage } from "@/lib/nav/page-access";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const inline = req.nextUrl.searchParams.get("inline") === "1";
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!canOpenPage("/documents/delivery-notes", user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await ctx.params;
  const result = await renderDeliveryNotePdf(orgId, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return new Response(new Blob([new Uint8Array(result.buffer)], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${result.filename}"`,
    },
  });
}
