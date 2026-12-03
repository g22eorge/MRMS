import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { pruneErrorEvents } from "@/lib/error-events";
import { purgeExpiredPortalSessions } from "@/lib/portal-auth";

export const dynamic = "force-dynamic";

/**
 * Weekly clean-up of the error log, which is diagnostic and kept for a month.
 * Audit events are a record and are never deleted (owner decision,
 * 2026-12-03): this route used to prune them after a year and no longer does.
 * Client-portal sessions that have expired go at the same time.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const errorsPruned = await pruneErrorEvents(30);
    const portalSessionsPurged = await purgeExpiredPortalSessions();
    return NextResponse.json({ ok: true, errorsPruned, portalSessionsPurged });
  } catch (err) {
    console.error("[cron/error-log-prune] POST error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
