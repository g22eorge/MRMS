import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { recordErrorEvent } from "@/lib/error-events";
import { runFollowUps, type FollowUpSummary } from "@/lib/follow-ups/run";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Daily at 07:00 UTC (10:00 Kampala), for every business that turned
 * follow-ups on. Re-runs are safe: a client gets at most one in 30 days.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const orgs = await prisma.followUpSettings.findMany({ where: { enabled: true, org: { isActive: true } }, select: { orgId: true } });
    const summary: FollowUpSummary = { queued: 0, preview: 0, failed: 0, skipped: 0, unreachable: 0 };
    for (const { orgId } of orgs) {
      try {
        const outcome = await runFollowUps(orgId);
        for (const key of Object.keys(summary) as (keyof FollowUpSummary)[]) summary[key] += outcome[key];
      } catch (err) {
        console.error(`[cron/follow-ups] org ${orgId} failed:`, err);
        await recordErrorEvent(err, { route: "/api/cron/follow-ups", kind: "cron" }).catch(() => {});
      }
    }
    return NextResponse.json({ organisations: orgs.length, ...summary });
  } catch (err) {
    console.error("[cron/follow-ups] POST error:", err);
    await recordErrorEvent(err, { route: "/api/cron/follow-ups", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
