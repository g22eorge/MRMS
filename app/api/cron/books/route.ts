import { NextRequest, NextResponse } from "next/server";

import { syncCostOfSalesBooks } from "@/lib/accounting/cost-of-sales-books";
import { assertCronAuthorized } from "@/lib/cron-auth";
import { recordErrorEvent } from "@/lib/error-events";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Daily, 21:15 UTC (00:15 Kampala): for every business whose stock books have
 * started (ADR-014), post the opening entry on the first day, then each day's
 * cost of goods sold. Safe to run again; one business's failure never stops
 * the rest.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const orgs = await prisma.organization.findMany({ where: { stockBooksFrom: { lte: new Date() } }, select: { id: true } });
    const summary = { organisations: orgs.length, opened: 0, posted: 0, skippedClosed: 0 };
    for (const { id } of orgs) {
      try {
        const run = await syncCostOfSalesBooks(id);
        if (run.opened) summary.opened += 1;
        summary.posted += run.posted;
        summary.skippedClosed += run.skippedClosed;
      } catch (err) {
        console.error(`[cron/books] org ${id} failed:`, err);
        await recordErrorEvent(err, { route: "/api/cron/books", kind: "cron" }).catch(() => {});
      }
    }
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron/books] POST error:", err);
    await recordErrorEvent(err, { route: "/api/cron/books", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
