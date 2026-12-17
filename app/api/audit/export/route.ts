import { NextRequest, NextResponse } from "next/server";

import { AUDIT_SOURCE_WORDS, auditCsvHeader, auditCsvPages } from "@/lib/audit/read";
import { csvCell, csvDate, csvDateTime } from "@/lib/csv";
import { loadOrgZone } from "@/lib/org-zone";
import { assertPlatformAdmin } from "@/lib/platform-admin";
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

  // The console's own check, two-step sign-in included (AO).
  const isPlatformAdmin = Boolean(await assertPlatformAdmin());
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

  // The part of the record the audit page is showing: its tabs send `source`.
  // With none, the file holds both parts, as it always has.
  const sourceParam = req.nextUrl.searchParams.get("source");
  const source = sourceParam === "job" || sourceParam === "system" ? sourceParam : undefined;
  // Times are on the business's clock; across businesses, on the default one.
  const zone = await loadOrgZone(orgId);
  // Only the platform reads across businesses, so only its file names them.
  const options = { zone, withBusiness: scope === "platform" };
  const now = new Date();

  const pages = auditCsvPages({ orgId, ...(action ? { action } : {}), ...(source ? { source } : {}) }, options);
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
      // The byte-order mark first, then what is true of the whole file, then
      // the headings: the same shape as every other spreadsheet download.
      const aboutLines: Array<[string, string]> = [
        ["Report", "Audit record"],
        ["Part of the record", source ? AUDIT_SOURCE_WORDS[source] : `${AUDIT_SOURCE_WORDS.system}, then ${AUDIT_SOURCE_WORDS.job.toLowerCase()}`],
        ["Exported at", csvDateTime(now, zone)],
      ];
      const top = aboutLines.map(([label, value]) => `${csvCell(label)},${csvCell(value)}`).join("\r\n");
      controller.enqueue(encoder.encode(`\uFEFF${top}\r\n\r\n${auditCsvHeader(options)}\r\n`));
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
      "content-disposition": `attachment; filename="audit-${filenameScope}${source ? `-${source === "job" ? "job-history" : "settings"}` : ""}-${csvDate(now, zone)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
