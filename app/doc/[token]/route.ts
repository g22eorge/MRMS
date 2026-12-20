import { NextRequest, NextResponse } from "next/server";

import { recordAudit } from "@/lib/audit/record";
import { isDocumentKind, renderCareDocument } from "@/lib/claude-connector/documents";
import { isShareableKind, readDocumentLinkToken } from "@/lib/documents/share-link";
import { clientIpFrom } from "@/lib/client-ip";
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

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Per address. One count for every visitor let anyone sending junk requests
  // stop every client's links at once (owner, 2026-12-20).
  const limit = await checkRateLimit(`document-link:${clientIpFrom(req.headers)}`, { limit: 30, windowMs: 60 * 1000 });
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: rateLimitHeaders(limit.retryAfterMs) });
  }

  const check = readDocumentLinkToken(token);
  if (check.status === "expired") return plain("This link has expired. Please ask for a new one.", 410);
  if (check.status !== "ok" || !isDocumentKind(check.kind) || !isShareableKind(check.kind)) return plain("This link does not work.", 404);
  // Links the business cancelled (Settings → Data) no longer open.
  const org = await prisma.organization.findUnique({ where: { id: check.orgId }, select: { documentLinksValidFrom: true } });
  if (org?.documentLinksValidFrom && check.issuedAt < org.documentLinksValidFrom) {
    return plain("This link was cancelled. Please ask for a new one.", 410);
  }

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
