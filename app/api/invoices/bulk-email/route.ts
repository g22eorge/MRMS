import { NextRequest, NextResponse } from "next/server";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { shareInvoiceDocument } from "@/lib/notifications/share-document";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { apiModuleDenied } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";

export async function POST(req: NextRequest) {
  const { user, org: orgSession } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(user?.orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
  const orgId = user.orgId;
  if (!orgId) return NextResponse.json({ error: "No organization" }, { status: 400 });

  const form = await req.formData();
  const ids = JSON.parse(form.get("ids") as string) as string[];
  const db = orgDb(orgId);

  const invoices = await db.invoice.findMany({
    where: { id: { in: ids.slice(0, 100) }, orgId: orgId, ...branchWhere(user), status: { not: "VOID" } },
    select: { id: true, invoiceNumber: true },
  });

  // The invoice PDF goes as an attachment, under the business's own name,
  // through the same send as the invoice's Email button. This used to send a
  // text body with no document, headed "from Eagle Info Solutions" whichever
  // business sent it, and priced in USD when the invoice had no currency.
  let sentCount = 0;
  for (const invoice of invoices) {
    const sent = await shareInvoiceDocument({ orgId, invoiceId: invoice.id, channel: "email" });
    if (!sent) continue;
    sentCount += 1;
    await writeSystemAuditEvent({
      orgId: orgId,
      action: "INVOICE_EMAIL_SENT",
      entityType: "Invoice",
      entityId: invoice.id,
      actorUserId: user.id,
      summary: `Bulk email sent for ${invoice.invoiceNumber}`,
    });
  }

  revalidatePath("/documents/invoices");
  // Counts, not a redirect: the bulk bar reads JSON, and a followed redirect
  // left it nothing to read, so it reported every invoice as sent.
  return NextResponse.json({ sent: sentCount, skipped: invoices.length - sentCount });
}
