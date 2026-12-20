import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { pruneErrorEvents, recordErrorEvent } from "@/lib/error-events";
import { purgeExpiredPortalSessions } from "@/lib/portal-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Weekly clean-up of the error log, which is diagnostic and kept for a month.
 * Audit events are a record and are never deleted (owner decision,
 * 2026-12-03): this route used to prune them after a year and no longer does.
 * Client-portal sessions that have expired go at the same time, and so do
 * rate-limit windows that ended over a day ago.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const errorsPruned = await pruneErrorEvents(30);
    const portalSessionsPurged = await purgeExpiredPortalSessions();
    // Rate-limit windows that ended over a day ago: every API call writes one
    // and nothing removed them, so the table only grew (owner, 2026-12-20).
    const { count: rateLimitsPruned } = await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date(Date.now() - 86_400_000) } } });
    return NextResponse.json({ ok: true, errorsPruned, portalSessionsPurged, rateLimitsPruned });
  } catch (err) {
    console.error("[cron/error-log-prune] POST error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/error-log-prune", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
