import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { recordErrorEvent } from "@/lib/error-events";
import { onLiveSite } from "@/lib/platform/leftover-files";
import { pruneRequestPhotos } from "@/lib/repair-requests/photos";

export const dynamic = "force-dynamic";

/** Daily: deletes photos on repair requests that never became a job (lib/repair-requests/photos.ts). */
export async function POST(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  // A copy of the live records elsewhere points at the same files.
  if (!onLiveSite()) return NextResponse.json({ ok: true, skipped: "not the live site" });

  try {
    const { deleted, filesLeft } = await pruneRequestPhotos();
    if (filesLeft > 0) {
      // Their records are gone, so nothing tries again: the console's leftover files is where to finish it.
      await recordErrorEvent(new Error("Old repair request photos were not all deleted from storage. Clear them under leftover files."), { route: "/api/cron/request-photos", kind: "cron" });
    }
    return NextResponse.json({ ok: filesLeft === 0, deleted, filesLeft }, { status: filesLeft > 0 ? 500 : 200 });
  } catch (err) {
    console.error("[cron/request-photos] POST error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/request-photos", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = POST;
