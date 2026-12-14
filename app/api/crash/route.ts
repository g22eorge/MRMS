import { after, NextRequest, NextResponse } from "next/server";

import { clientIpFrom } from "@/lib/client-ip";
import { readCrashReport, withoutLinks } from "@/lib/crash-reports";
import { sendCrashAlert } from "@/lib/email";
import { recordErrorEvent } from "@/lib/error-events";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const DAY = 24 * 60 * 60_000;
const MAX_BODY = 16_000;

/**
 * A page that crashed in somebody's browser (lib/client-crash.ts). Recorded
 * with the server's own errors, and emailed at most once a day for one crash.
 *
 * Open without a session, since a public page can crash too. So it is limited
 * by address and in all, and no more than five emails go out in a day.
 */
export async function POST(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const from = clientIpFrom(request.headers);
  for (const [key, limit] of [[`crash:${from}`, 20], ["crash-all", 300]] as const) {
    const { allowed, retryAfterMs } = await checkRateLimit(key, { limit, windowMs: 60 * 60_000 });
    if (!allowed) return NextResponse.json({ error: "Too many reports." }, { status: 429, headers: rateLimitHeaders(retryAfterMs) });
  }

  const tooLarge = () => NextResponse.json({ error: "Too large" }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return tooLarge();
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY) return tooLarge();
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // Not a report; answered below.
  }
  const crash = readCrashReport(body);
  if (!crash) return NextResponse.json({ error: "Invalid report" }, { status: 400 });

  const error = new Error(crash.message);
  error.stack = crash.stack ?? undefined;
  await recordErrorEvent(error, { route: crash.route, path: crash.path, kind: "browser" });

  // The owner's inbox, which already gets the repair request alerts.
  const to = process.env.REPAIR_REQUEST_ALERT_EMAIL;
  if (to) {
    after(async () => {
      const first = await checkRateLimit(`crash-email:${crash.fingerprint}`, { limit: 1, windowMs: DAY });
      if (!first.allowed) return;
      // One visitor cannot use up the day's emails.
      const mine = await checkRateLimit(`crash-email-from:${from}`, { limit: 2, windowMs: DAY });
      if (!mine.allowed) return;
      const today = await checkRateLimit("crash-email-all", { limit: 5, windowMs: DAY });
      if (today.allowed) await sendCrashAlert(to, withoutLinks(crash.route || "an unknown page"), withoutLinks(crash.message));
    });
  }
  return new NextResponse(null, { status: 204 });
}
