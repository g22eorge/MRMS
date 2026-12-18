import { NextRequest, NextResponse } from "next/server";

import { connectorAccess } from "@/lib/claude-connector/access";
import { handleMessage } from "@/lib/claude-connector/rpc";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * The Claude connector: a Model Context Protocol endpoint that lets Claude
 * read Eagle's care data and load supplier price lists. The secret key in the
 * address is the only credential, so the route answers 404 to anything else,
 * including when the connector is switched off. See docs/claude-connector.md.
 */
const notFound = () => new NextResponse("Not found", { status: 404 });

type Params = { params: Promise<{ key: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { key } = await params;
  const access = connectorAccess(key, request.headers.get("host"));
  if (!access) return notFound();

  const limit = await checkRateLimit("claude-connector", { limit: 120, windowMs: 60 * 1000 });
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: rateLimitHeaders(limit.retryAfterMs) });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const ctx = { orgId: access.orgId, db: prisma };
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => handleMessage(m, ctx)))).filter((r) => r !== null);
    return replies.length ? NextResponse.json(replies) : new NextResponse(null, { status: 202 });
  }
  const answer = await handleMessage(body as Record<string, unknown>, ctx);
  return answer ? NextResponse.json(answer) : new NextResponse(null, { status: 202 });
}

/** No server-sent stream is offered; clients fall back to plain POST. */
export async function GET(request: NextRequest, { params }: Params) {
  const { key } = await params;
  if (!connectorAccess(key, request.headers.get("host"))) return notFound();
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { key } = await params;
  if (!connectorAccess(key, request.headers.get("host"))) return notFound();
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
