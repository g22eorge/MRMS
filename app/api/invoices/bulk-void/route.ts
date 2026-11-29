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
    where: { id: { in: ids }, orgId, status: { not: "VOID" } },
    select: { id: true, invoiceNumber: true, paidAmount: true },
  });
  const targets = candidates.filter((c) => (c.paidAmount ?? 0) <= 0.005);
  const skippedPaid = candidates.length - targets.length;

  for (const target of targets) {
    await prisma.$transaction(async (tx) => {
      // Org-scoped write (see single-void): the candidate was verified
      // in-org, but the write itself must carry orgId.
      const voided = await tx.invoice.updateMany({ where: { id: target.id, orgId }, data: { status: "VOID" } });
      if (!voided.count) throw new Error("Invoice not found");
      const inv = { invoiceNumber: target.invoiceNumber };
      const partLines = await tx.invoiceLine.findMany({
        where: { invoiceId: target.id, orgId, sourceType: "Part", sourceId: { not: null } },
        select: { sourceId: true, quantity: true, description: true, saleUomFactor: true },
      });
      for (const line of partLines) {
        if (!line.sourceId) continue;
        // Restore base stock units using the factor snapshot from issue time.
        const qty = Math.round(line.quantity * (line.saleUomFactor ?? 1));
        if (qty <= 0) continue;
        const part = await tx.part.findFirst({ where: { id: line.sourceId, orgId }, select: { id: true } });
        if (!part) continue;
        await tx.part.updateMany({ where: { id: part.id, orgId }, data: { qtyOnHand: { increment: qty } } });
        await tx.partStockTransaction.create({
          data: { partId: part.id, orgId, type: "IN", quantity: qty, reason: `Invoice ${inv.invoiceNumber} voided: ${line.description}`.slice(0, 500), createdById: user.id },
        });
      }
    });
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
  return NextResponse.json({ voided: targets.length, skipped: skippedPaid });
}
