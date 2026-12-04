import { NextRequest, NextResponse } from "next/server";

import { apiModuleDenied } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";
import { ownDocumentsOnly } from "@/lib/nav/page-access";
import { renderInvoicePdf } from "@/lib/pdf/document-renderers";
import { can } from "@/lib/permissions";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  // `?inline=0` forces download; default renders inline (mobile share options).
  const inline = _req.nextUrl.searchParams.get("inline") !== "0";
  const { user, orgId } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role) || can.createInvoices(user))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await ctx.params;
  // Sales staff get the PDF of an invoice they raised, and no other.
  if (ownDocumentsOnly(user)) {
    const own = await prisma.invoice.findFirst({ where: { id, orgId, createdById: user.id }, select: { id: true } });
    if (!own) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const result = await renderInvoicePdf(orgId, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return new Response(new Blob([new Uint8Array(result.buffer)], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${result.filename}"`,
    },
  });
}
