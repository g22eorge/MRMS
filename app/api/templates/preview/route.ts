/**
 * GET /api/templates/preview?key=invoice_classic&kind=INVOICE
 *
 * Renders a sample PDF for a given template key so users can preview it
 * before setting it as default. Uses realistic dummy data — no real job or
 * client data is exposed.
 */
import { pdfInline, safePdfFilename } from "@/lib/pdf/pdf-response";
import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { buildTemplatePreview } from "@/lib/pdf/template-preview";
import type { DocKind, TemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Logo resolver (same as invoice route) ─────────────────────────────────────

async function resolveLogoDataUri(): Promise<string | undefined> {
  // These previews show what will be printed, so they take the same
  // dark-on-transparent variant the real documents do rather than the
  // white-on-black brand asset, which would preview as a black slab.
  for (const name of ["eagle-info-logo-doc.png", "eagle-info-logo.png"]) {
    try {
      const file = fileURLToPath(new URL(`../../../../public/${name}`, import.meta.url));
      const bytes = await readFile(file);
      return `data:image/png;base64,${bytes.toString("base64")}`;
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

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

  const logoUrl = await resolveLogoDataUri();

  try {
    const { element, filename } = buildTemplatePreview({ kind, key, branding, currency, logoUrl });
    const pdf = await renderToBuffer(element as never);
    return new Response(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), {
      headers: {
        "content-type":        "application/pdf",
        "content-disposition": `${pdfInline(searchParams) ? "inline" : "attachment"}; filename="${safePdfFilename(filename)}"`,
        "cache-control":       "private, max-age=60",
      },
    });
  } catch (err) {
    const msg   = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack   : undefined;
    console.error("[template-preview]", msg, stack);
    return NextResponse.json(
      { error: "Failed to render preview", detail: msg },
      { status: 500 },
    );
  }
}
