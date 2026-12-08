import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { runOverdueChecksForOrg } from "@/lib/jobs/overdue-alerts";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Daily overdue check, 05:30 UTC (08:30 Kampala). For every org: tell the
 * managers and technicians which repairs are past their promised time, and
 * the managers which purchase orders are past their expected date
 * (lib/jobs/overdue-alerts.ts).
 *
 * Re-runs are safe: a person gets one note of each kind a day. One org's bad
 * data never stops the rest.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const orgs = await prisma.organization.findMany({ select: { id: true } });
    const summary = { overdueJobs: 0, latePurchaseOrders: 0, lowStock: 0, alerted: 0, organisations: orgs.length };
    for (const { id } of orgs) {
      try {
        const outcome = await runOverdueChecksForOrg(id);
        summary.overdueJobs += outcome.overdueJobs;
        summary.latePurchaseOrders += outcome.latePurchaseOrders;
        summary.lowStock += outcome.lowStock;
        summary.alerted += outcome.alerted;
      } catch (err) {
        console.error(`[cron/overdue] org ${id} failed:`, err);
      }
    }
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron/overdue] POST error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
