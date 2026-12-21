/**
 * GET /api/templates/preview?key=invoice_classic&kind=INVOICE
 *
 * Renders a sample PDF for a given template key so users can preview it
 * before setting it as default. Uses realistic dummy data — no real job or
 * client data is exposed.
 */
import { pdfInline, safePdfFilename } from "@/lib/pdf/pdf-response";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";

import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { buildTemplatePreview } from "@/lib/pdf/template-preview";
import type { DocKind, TemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── GET handler ────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  // Auth check — anyone who can view financials or manage branding can preview
  const { user, orgId } = await requireOrgSession();
  if (
    !can.viewFinancials(user) &&
    !can.manageUsers(user) &&
    !["ADMIN", "MANAGER", "OPS", "FRONT_DESK"].includes(user.role)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const key  = (searchParams.get("key")  ?? "").trim() as TemplateKey;
  const kind = (searchParams.get("kind") ?? "").trim().toUpperCase() as DocKind;

  const VALID_KINDS: DocKind[] = ["INVOICE", "QUOTATION", "JOB_CARD", "RECEIPT"];
  if (!key || !VALID_KINDS.includes(kind)) {
    return NextResponse.json({ error: "Missing or invalid key/kind" }, { status: 400 });
  }

  const branding = await getDocumentBrandingSettings(orgId);
  const orgRow   = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }).catch(() => null);
  const currency = orgRow?.baseCurrency ?? "UGX";

  const logoUrl = await resolveInvoiceLogo(orgId);

  try {
    // A business in another trade previews a sample job in its own words.
    const docTrade = await loadDocTrade(orgId);
    const sw = docTrade.repair ? null : await loadScreenWords(orgId);
    const trade = sw && docTrade.terms ? { item: sw.item, items: sw.items, Item: sw.Item, worker: sw.worker, terms: docTrade.terms } : null;
    const { element, filename } = buildTemplatePreview({ kind, key, branding, currency, logoUrl, trade });
    const pdf = await renderToBuffer(element as never);
    return new Response(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), {
      headers: {
        "content-type":        "application/pdf",
        "content-disposition": `${pdfInline(searchParams) ? "inline" : "attachment"}; filename="${safePdfFilename(filename)}"`,
        "cache-control":       "private, max-age=60",
      },
    });
  } catch (err) {
    console.error("[template-preview]", err);
    return NextResponse.json(
      { error: "Failed to render preview" },
      { status: 500 },
    );
  }
}
