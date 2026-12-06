import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { raiseDueRecurringInvoices } from "@/lib/commercial/recurring-invoices";

export const dynamic = "force-dynamic";

/**
 * Daily recurring-invoice run, 06:15 UTC (09:15 Kampala). For every business:
 * raise each recurring invoice that is active, ticked to raise by itself, and
 * whose next date has come.
 *
 * Re-runs are safe: each one is claimed by moving its next date on before its
 * invoice is made, so a second run finds nothing due. One failure never stops
 * the rest.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    return NextResponse.json(await raiseDueRecurringInvoices());
  } catch (err) {
    console.error("[cron/recurring-invoices] POST error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// The scheduler issues a GET; sharing the handler keeps the job from 405-ing.
export const GET = POST;
