import { NextRequest, NextResponse } from "next/server";

import { recordAudit } from "@/lib/audit/record";
import { isDocumentKind, renderCareDocument } from "@/lib/claude-connector/documents";
import { readDocumentLinkToken } from "@/lib/documents/share-link";
import { pdfAttachmentResponse } from "@/lib/pdf/pdf-response";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A document link a client taps (lib/documents/share-link.ts): opens the PDF
 * with no sign-in. Only a signed, unexpired link renders anything; the page
 * is never indexed or cached, and every open is written to the audit log.
 */
const plain = (text: string, status: number) =>
  new NextResponse(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limit = await checkRateLimit("document-link", { limit: 120, windowMs: 60 * 1000 });
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: rateLimitHeaders(limit.retryAfterMs) });
  }

  const check = readDocumentLinkToken(token);
  if (check.status === "expired") return plain("This link has expired. Please ask for a new one.", 410);
  if (check.status !== "ok" || !isDocumentKind(check.kind)) return plain("This link does not work.", 404);

  const rendered = await renderCareDocument(prisma, check.orgId, check.kind, check.id, check.preparedBy ?? "");
  if (!rendered.ok) return plain("This document is not available any more.", 404);

  await recordAudit({
    orgId: check.orgId,
    entityType: "DocumentLink",
    entityId: `${check.kind}:${check.id}`,
    action: "DOCUMENT_LINK_OPENED",
    summary: `Document link opened: ${rendered.filename}`,
  }).catch(() => false);

  const response = pdfAttachmentResponse(rendered.buffer, rendered.filename, true);
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("x-robots-tag", "noindex");
  return response;
}
