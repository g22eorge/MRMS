import { NextRequest, NextResponse } from "next/server";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

import { createDeliveryNoteFromInvoice } from "@/lib/commercial/delivery-note-from-invoice";
import { sendInvoiceViaWhatsAppAction } from "@/app/(app)/jobs/[id]/actions";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import type { DeliveryMethod } from "@prisma/client";
import { apiModuleDenied } from "@/lib/module-access";
import { voidInvoice } from "@/lib/commercial/invoice-stock";
import { branchWhere } from "@/lib/branches/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, orgId, org: orgSession } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "INVOICING");
  if (moduleDenied) return moduleDenied;
  try {
    assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
  const { id } = await ctx.params;

  const invoice = await prisma.invoice.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { id: true, orgId: true, invoiceNumber: true, status: true, jobId: true, totalAmount: true, paidAmount: true, clientId: true } });
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await _req.json().catch(() => ({}));
  const action = String(body.action ?? "").trim();

  if (action === "update") {
    if (!(can.approveInvoices(user) || ["ADMIN", "OPS"].includes(user.role))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const data: Record<string, unknown> = {};
    if (body.subject !== undefined) data.subject = body.subject ? String(body.subject).trim() : null;
    if (body.notes !== undefined) data.notes = body.notes ? String(body.notes).trim() : null;
    if (body.dueDate !== undefined) data.dueDate = body.dueDate ? new Date(String(body.dueDate)) : null;
    // Do NOT accept an arbitrary `status` here — VOID/PAID have dedicated flows
    // (stock restoration, ledger posting, payment-sync). Whitelist invoiceType.
    if (body.invoiceType && ["REPAIR", "SERVICE", "MERCHANDISE", "CONTRACT", "OTHER"].includes(String(body.invoiceType))) {
      data.invoiceType = String(body.invoiceType);
    }

    const updated = await prisma.invoice.update({ where: { id: invoice.id }, data });
    await writeSystemAuditEvent({ orgId: invoice.orgId, actorUserId: user.id, entityType: "Invoice", entityId: invoice.id, action: "INVOICE_UPDATED", summary: `${updated.invoiceNumber} updated` });
    revalidatePath("/documents/invoices");
    revalidatePath(`/documents/invoices/${invoice.id}`);
    return NextResponse.json(updated);
  }

  if (action === "deliveryNote") {
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const deliveredByName = String(body.deliveredByName ?? "").trim();
    const receivedByName = String(body.receivedByName ?? "").trim();
    const note = String(body.note ?? "").trim();
    const methodRaw = String(body.deliveryMethod ?? "PICKUP").trim();
    const deliveryMethod = (["PICKUP", "DELIVERY", "COURIER"].includes(methodRaw) ? methodRaw : "PICKUP") as DeliveryMethod;
    if (!deliveredByName || !receivedByName) return NextResponse.json({ error: "missing-fields" }, { status: 400 });

    // Shared with the documents page and the invoice page so all three agree
    // on when a delivery note may be raised. This route used to write a single
    // generic line rather than the invoice's actual lines, and logged the
    // invoice id as the delivery note's in the audit trail; the helper does
    // both correctly.
    const result = await createDeliveryNoteFromInvoice({
      orgId,
      invoiceId: invoice.id,
      actorUserId: user.id,
      deliveredByName,
      receivedByName,
      deliveryMethod,
      note,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 404 });
    const deliveryNoteNumber = result.deliveryNoteNumber;

    revalidatePath("/documents/invoices");
    revalidatePath(`/documents/invoices/${invoice.id}`);
    if (result.duplicate) {
      return NextResponse.json({ ok: true, deliveryNoteNumber, duplicate: true });
    }
    return NextResponse.json({ ok: true, deliveryNoteNumber });
  }

  if (action === "whatsapp") {
    if (!invoice.jobId) return NextResponse.json({ error: "Standalone invoices must be sent from the job page." }, { status: 400 });
    // The action reports refusals and provider errors; this used to drop them
    // and answer ok.
    const sent = await sendInvoiceViaWhatsAppAction(invoice.jobId);
    if (!sent.success) {
      return NextResponse.json({ error: sent.error ?? "WhatsApp send failed" }, { status: sent.error === "Not authorised" ? 403 : 502 });
    }
    revalidatePath("/documents/invoices");
    revalidatePath(`/documents/invoices/${invoice.id}`);
    return NextResponse.json({ ok: true });
  }

  if (action === "void") {
    if (!can.voidInvoices(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    // Locked, refused while money is collected, and the stock the invoice
    // took put back once: lib/commercial/invoice-stock.ts.
    const result = await prisma.$transaction((tx) => voidInvoice(tx, { orgId, invoiceId: invoice.id, userId: user.id }));
    if (result.status === "NOT_FOUND") return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    if (result.status === "HAS_CREDIT_NOTES") {
      return NextResponse.json(
        { error: `${result.invoiceNumber} has a credit note or was paid in full before, so it is not voided. Issue a credit note for what is left instead.` },
        { status: 400 },
      );
    }
    if (result.status === "HAS_PAYMENTS") {
      return NextResponse.json(
        { error: "This invoice has payments recorded. Refund or delete the payments first, then void it." },
        { status: 400 },
      );
    }
    const updated = { id: invoice.id, invoiceNumber: result.invoiceNumber, status: "VOID" as const };
    if (result.status === "ALREADY_VOID") return NextResponse.json({ updated });
    await writeSystemAuditEvent({ orgId: invoice.orgId, actorUserId: user.id, entityType: "Invoice", entityId: invoice.id, action: "INVOICE_VOIDED", summary: `${updated.invoiceNumber} voided` });
    revalidatePath("/documents/invoices");
    revalidatePath(`/documents/invoices/${invoice.id}`);
    return NextResponse.json({ updated });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
