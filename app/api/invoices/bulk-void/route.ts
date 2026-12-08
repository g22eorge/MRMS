import { NextRequest, NextResponse } from "next/server";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { prisma } from "@/lib/prisma";
import { sanitizeText } from "@/lib/sanitize";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { apiModuleDenied } from "@/lib/module-access";
import { voidInvoice } from "@/lib/commercial/invoice-stock";
import { branchWhere } from "@/lib/branches/scope";

export async function POST(req: NextRequest) {
  const { user, org: orgSession } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(user?.orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  // Voiding destroys invoice records: canonical voidInvoices grant only
  // (ADMIN/FINANCE + explicit grants), no role backdoor.
  if (!can.voidInvoices(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  const form = await req.formData();
  const ids = JSON.parse(form.get("ids") as string) as string[];
  const reason = sanitizeText(form.get("reason") as string) || "Bulk void";
  const orgId = user.orgId;
  if (!orgId) return NextResponse.json({ error: "No organization" }, { status: 400 });
  const db = orgDb(orgId);

  // Void each invoice through the same logic as single-void (restore Part-line
  // stock, audit) instead of a blanket updateMany that silently leaked stock.
  // Pre-fetch org-scoped so the raw tx updates below are tenant-safe, and so we
  // only touch — and audit — invoices that were actually not already void.
  // Exclude invoices with money collected: same gate as single-void, since
  // voiding would orphan received cash + its ledger entries against a cancelled
  // document. Those must be refunded first. Report how many were skipped.
  const candidates = await db.invoice.findMany({
    where: { id: { in: ids }, orgId, ...branchWhere(user), status: { not: "VOID" } },
    select: { id: true },
  });
  let voidedCount = 0;
  let skippedPaid = 0;
  for (const target of candidates) {
    // The same void as the single action (lib/commercial/invoice-stock.ts):
    // locked, refused while money is collected, stock put back once.
    const result = await prisma.$transaction((tx) => voidInvoice(tx, { orgId, invoiceId: target.id, userId: user.id }));
    if (result.status === "HAS_PAYMENTS" || result.status === "HAS_CREDIT_NOTES") skippedPaid += 1;
    if (result.status !== "VOIDED") continue;
    voidedCount += 1;
    await writeSystemAuditEvent({
      orgId: orgId,
      action: "INVOICE_VOIDED",
      entityType: "Invoice",
      entityId: target.id,
      actorUserId: user.id,
      summary: `${reason}`,
    });
  }

  revalidatePath("/documents/invoices");
  // Counts, not a redirect: the bar reloads the page it is on, so the
  // "skipped" notice carried on the redirect URL was never seen.
  return NextResponse.json({ voided: voidedCount, skipped: skippedPaid });
}
