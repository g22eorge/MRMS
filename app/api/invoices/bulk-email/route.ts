import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserRole } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { shareInvoiceDocument } from "@/lib/notifications/share-document";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { apiModuleDenied } from "@/lib/module-access";

export async function POST(req: NextRequest) {
  const { user } = await getCurrentUserRole();
  const moduleDenied = await apiModuleDenied(user?.orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  if (!(can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = user.orgId;
  if (!orgId) return NextResponse.json({ error: "No organization" }, { status: 400 });

  const form = await req.formData();
  const ids = JSON.parse(form.get("ids") as string) as string[];
  const db = orgDb(orgId);

  const invoices = await db.invoice.findMany({
    where: { id: { in: ids.slice(0, 100) }, orgId: orgId },
    select: { id: true, invoiceNumber: true },
  });

  // The invoice PDF goes as an attachment, under the business's own name,
  // through the same send as the invoice's Email button. This used to send a
  // text body with no document, headed "from Eagle Info Solutions" whichever
  // business sent it, and priced in USD when the invoice had no currency.
  for (const invoice of invoices) {
    const sent = await shareInvoiceDocument({ orgId, invoiceId: invoice.id, channel: "email" });
    if (!sent) continue;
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
  return NextResponse.redirect(new URL("/documents/invoices", req.url));
}
