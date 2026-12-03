import { NextRequest, NextResponse } from "next/server";

import { auditCsvHeader, auditCsvPages } from "@/lib/audit/read";
import { eatDateKey } from "@/lib/date-eat";
import { checkIsPlatformAdmin } from "@/lib/platform-admin";
import { getCurrentUserRoleOptional } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * The audit record as a CSV: the system record and job history, to the end.
 *
 * The first page is read before the response starts, so a record that cannot
 * be read answers 500 rather than an empty file that looks like "nothing
 * happened". A failure further in breaks the download, which the browser
 * reports; it does not end the file early as if it were complete.
 */
export async function GET(req: NextRequest) {
  const { user } = await getCurrentUserRoleOptional();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const isPlatformAdmin = checkIsPlatformAdmin(user.email) && user.role === "ADMIN";
  const scope = req.nextUrl.searchParams.get("scope") ?? "org";
  const action = req.nextUrl.searchParams.get("action")?.trim() ?? "";
  const requestedOrgId = req.nextUrl.searchParams.get("orgId")?.trim() ?? "";

  let orgId: string | undefined;
  if (scope === "platform") {
    if (!isPlatformAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    orgId = requestedOrgId || undefined;
  } else {
    if (user.role !== "ADMIN" || !user.orgId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    orgId = user.orgId;
  }

  const pages = auditCsvPages({ orgId, ...(action ? { action } : {}) });
  let first: IteratorResult<string>;
  try {
    first = await pages.next();
  } catch (error) {
    console.error("[audit/export] could not read the audit record:", error);
    return NextResponse.json({ error: "The audit record could not be read. Nothing was exported; try again." }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(auditCsvHeader + "\n"));
      if (!first.done) controller.enqueue(encoder.encode(first.value));
    },
    async pull(controller) {
      try {
        const next = await pages.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch (error) {
        console.error("[audit/export] failed part way through:", error);
        controller.error(error);
      }
    },
  });

  const filenameScope = scope === "platform" ? "platform" : "org";
  return new NextResponse(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-${filenameScope}-${eatDateKey()}.csv"`,
      "cache-control": "no-store",
    },
  });
}
