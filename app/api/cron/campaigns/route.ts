import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { sendDueCampaigns } from "@/lib/campaigns/send";
import { recordErrorEvent } from "@/lib/error-events";

export const dynamic = "force-dynamic";

/**
 * Every 15 minutes: send the campaigns whose scheduled time has come. The
 * schedule date on a campaign used to be saved and shown, and nothing acted
 * on it.
 *
 * Re-runs are safe: a campaign is marked as started by the schedule before
 * its first message goes, so a second call finds nothing to do.
 */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    return NextResponse.json(await sendDueCampaigns());
  } catch (err) {
    console.error("[cron/campaigns] POST error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/campaigns", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
