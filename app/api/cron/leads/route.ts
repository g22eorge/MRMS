import { orgsWithModule } from "@/lib/module-where";
import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { runLeadsForOrg } from "@/lib/leads/daily";
import { prisma } from "@/lib/prisma";
import { recordErrorEvent } from "@/lib/error-events";

export const dynamic = "force-dynamic";

/**
 * Daily leads run, 05:00 UTC (08:00 Kampala, as the shop opens). For every
 * org: remind each person of the leads due a follow-up today, once, and mark
 * as stale the open leads with nothing recorded for 30 days.
 *
 * Re-runs are safe: a person gets one reminder a day and a stale lead is no
 * longer open. One org's bad data never stops the rest.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const orgs = await prisma.organization.findMany({ where: orgsWithModule("SALES"), select: { id: true } });
    const summary = { stale: 0, reminded: 0, organisations: orgs.length };
    for (const { id } of orgs) {
      try {
        const outcome = await runLeadsForOrg(id);
        summary.stale += outcome.stale;
        summary.reminded += outcome.reminded;
      } catch (err) {
        console.error(`[cron/leads] org ${id} failed:`, err);
        // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
        await recordErrorEvent(err, { route: "/api/cron/leads", kind: "cron" }).catch(() => {});
      }
    }
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron/leads] POST error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/leads", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
