import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { orgsWithModule } from "@/lib/module-where";
import { runMorningSummaryForOrg } from "@/lib/morning-summary";
import { prisma } from "@/lib/prisma";
import { recordErrorEvent } from "@/lib/error-events";

export const dynamic = "force-dynamic";

/**
 * Morning summary, 04:30 UTC (07:30 Kampala), before the shop opens
 * (lib/morning-summary.ts).
 *
 * Re-runs are safe: a person gets one a day. One org's bad data never stops
 * the rest. Only in production: the development database is a copy of the real
 * one and its scheduler runs too, so it would write to real administrators.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;
  if (process.env.NODE_ENV !== "production") return NextResponse.json({ skipped: "not production" });

  try {
    const orgs = await prisma.organization.findMany({ where: { isActive: true, ...orgsWithModule("REPORTS") }, select: { id: true } });
    const summary = { sent: 0, failed: 0, organisations: orgs.length };
    for (const { id } of orgs) {
      try {
        const outcome = await runMorningSummaryForOrg(id);
        summary.sent += outcome.sent;
        summary.failed += outcome.failed;
      } catch (err) {
        console.error(`[cron/morning-summary] org ${id} failed:`, err);
        // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
        await recordErrorEvent(err, { route: "/api/cron/morning-summary", kind: "cron" }).catch(() => {});
      }
    }
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron/morning-summary] POST error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/morning-summary", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
