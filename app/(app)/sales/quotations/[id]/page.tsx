// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { flashError } from "@/lib/flash";
import { StockRefused } from "@/lib/inventory/stock";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma, QuotationStatus } from "@prisma/client";

import { MenuActionButton, MenuActionLink, MenuSection, MenuSharePdfButton, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { Button } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ShareButton } from "@/components/shared/ShareButton";
import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { QuotationStages } from "@/components/documents/QuotationStages";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { ensureInvoiceFromQuotation, quotationCanConvert } from "@/lib/commercial/document-workflow";
import { shareQuotationDocument } from "@/lib/notifications/share-document";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { formatEATDate, formatEATDateTime, eatDateKey } from "@/lib/date-eat";
import { formatMoney } from "@/lib/currency";
import {
  addQuotationItem,
  deleteQuotation,
  removeQuotationItem,
  renewQuotation,
  updateQuotationDetails,
  updateQuotationItem,
  updateQuotationStatus,
} from "../../actions";
import { clientDisplayName } from "@/lib/client-name";

import { flash } from "@/lib/flash";
import { quotationHasExpired } from "@/lib/sales/quotation-expiry";
import { loadOrgZone } from "@/lib/org-zone";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { branchWhere } from "@/lib/branches/scope";
 const QUOTATION_STATUS_TONES: Record<QuotationStatus, BadgeTone> = {
  DRAFT: "neutral",
  SENT: "info",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  VOID: "danger",
};

export default async function QuotationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editError?: string; edit?: string }>;
}) {
  const { id: ref } = await params;
  const filters = await searchParams;
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  const id = await recordId("quotation", ref, orgId);

  if (!can.createQuotations(user) && !can.viewAllSales(user)) {
    redirect("/dashboard");
  }

  const quotationWhere: Prisma.QuotationWhereInput = {
    id,
    orgId,
    // A quotation of another branch is "not found" (ADR-012).
    ...branchWhere(user),
    ...(!can.viewAllSales(user) ? { createdById: user.id } : {}),
  };

  const quotation = await prisma.quotation.findFirst({
    where: quotationWhere,
    include: {
      lead: { select: { id: true, fullName: true, phone: true, email: true, organization: true } },
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true } },
      job: { select: { id: true, jobNumber: true } },
      createdBy: { select: { id: true, name: true } },
      approvedBy: { select: { id: true, name: true } },
      items: { orderBy: { createdAt: "asc" } },
    },
  }).catch(() => null);

  if (!quotation) notFound();

  // The convert target may be an invoice id or, on older rows, an invoice
  // number; resolve either so "View invoice" opens that invoice.
  const convertedInvoice = quotation.convertedToInvoiceId
    ? await prisma.invoice.findFirst({
        where: { orgId, OR: [{ id: quotation.convertedToInvoiceId }, { invoiceNumber: quotation.convertedToInvoiceId }] },
        select: { id: true },
      }).catch(() => null)
    : null;
  const convertedInvoiceHref = convertedInvoice ? `/documents/invoices/${convertedInvoice.id}` : "/documents/invoices";

  const currency = quotation.currency;
  const canSend = can.createQuotations(user) && quotation.status === "DRAFT";
  // An expired quotation is renewed (a new valid-until date) before anyone
  // approves it; a past rejection or a draft does not block approval.
  const zone = await loadOrgZone(orgId);
  const isExpired = quotationHasExpired(quotation, new Date(), zone);
  const canAccept = can.approveQuotations(user) && !isExpired && ["DRAFT", "SENT", "REJECTED"].includes(quotation.status);
  const canRenew = can.createQuotations(user) && isExpired && !quotation.convertedToInvoiceId && quotation.status !== "VOID";
  const renewDefault = eatDateKey(new Date(Date.now() + 14 * 86_400_000), zone);
  const canReject = can.createQuotations(user) && quotation.status === "SENT";
  const canEditDraft = can.createQuotations(user) && quotation.status === "DRAFT" && !quotation.convertedToInvoiceId;
  // Convertible whenever the client approves, at any time (VOID is the only
  // dead end) — the converter itself, not this gate, is the status rule.
  const canConvert = can.createInvoices(user) && quotationCanConvert(quotation.status) && !quotation.convertedToInvoiceId;
  // One-click from any live status: accept and raise the invoice in a single
  // step (the manual "Mark accepted" in between is redundant when you're
  // invoicing anyway).
  const canAcceptAndInvoice = canAccept && can.createInvoices(user) && !quotation.convertedToInvoiceId;
  const canOverrideDiscount = can.overrideDiscount(user);
  const recipientName = (quotation.client ? clientDisplayName(quotation.client) : null) ?? quotation.lead?.fullName ?? null;
  const recipientAddress = quotation.client?.address ?? null;
  const taxDisplayLabel = quotation.taxLabel ?? "Tax";
  const taxDisplayRate = quotation.taxRate ?? null;
  const pdfHref = `/api/quotations/${quotation.id}`;
  const recipientPhone = (quotation.client?.phone ?? quotation.lead?.phone ?? "").replace(/\D/g, "");
  const emailTo = quotation.client?.email ?? quotation.lead?.email ?? "";
  // Sends attach the PDF itself. The old share items put "PDF: <link to
  // /api/...>" in a WhatsApp or email message, a link that only opens for
  // someone signed in here, so the customer got a sign-in page.
  async function shareWhatsAppAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, "SALES");
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    const ok = await shareQuotationDocument({ orgId: actorOrg, quotationId: id, channel: "whatsapp" });
    redirect(flash(`/sales/quotations/${id}`, ok ? "Quotation sent by WhatsApp" : "WhatsApp send failed. Check the WhatsApp settings."));
  }
  async function shareEmailAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, "SALES");
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    const ok = await shareQuotationDocument({ orgId: actorOrg, quotationId: id, channel: "email" });
    redirect(flash(`/sales/quotations/${id}`, ok ? "Quotation emailed" : "Email send failed. Check the email settings."));
  }

  async function sendAction() {
    "use server";
    try {
      await updateQuotationStatus(id, "SENT");
    } catch {
      redirect(`/sales/quotations/${id}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function acceptAction() {
    "use server";
    try {
      await updateQuotationStatus(id, "ACCEPTED");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not accept the quotation";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function renewAction(formData: FormData) {
    "use server";
    const edit = formData.get("mode") === "edit";
    try {
      await renewQuotation(id, String(formData.get("validUntil") ?? ""), { edit });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not reactivate the quotation";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(flash(edit ? `/sales/quotations/${id}?edit=1` : `/sales/quotations/${id}`, edit ? "Quotation reopened as a draft. Edit it, then send it again." : "Quotation renewed"));
  }

  async function rejectAction() {
    "use server";
    try {
      await updateQuotationStatus(id, "REJECTED");
    } catch {
      redirect(`/sales/quotations/${id}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function updateDetailsAction(formData: FormData) {
    "use server";
    try {
      await updateQuotationDetails(id, {
        issueDate: String(formData.get("issueDate") ?? ""),
        validUntil: String(formData.get("validUntil") ?? ""),
        notes: String(formData.get("notes") ?? ""),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update quotation";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function addItemAction(formData: FormData) {
    "use server";
    try {
      await addQuotationItem(id, {
        description: String(formData.get("description") ?? ""),
        quantity: Math.max(1, Number(formData.get("quantity")) || 1),
        unitPrice: Math.max(0, Number(formData.get("unitPrice")) || 0),
        discount: Number(formData.get("discount") ?? 0),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to add item";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function updateItemAction(formData: FormData) {
    "use server";
    const itemId = String(formData.get("itemId") ?? "");
    try {
      await updateQuotationItem(itemId, {
        description: String(formData.get("description") ?? ""),
        quantity: Math.max(1, Number(formData.get("quantity")) || 1),
        unitPrice: Math.max(0, Number(formData.get("unitPrice")) || 0),
        discount: Number(formData.get("discount") ?? 0),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update item";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function removeItemAction(formData: FormData) {
    "use server";
    const itemId = String(formData.get("itemId") ?? "");
    try {
      await removeQuotationItem(itemId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to remove item";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function deleteAction() {
    "use server";
    try {
      await deleteQuotation(id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to delete quotation";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }
  }

  async function convertToInvoiceAction() {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "SALES");
    if (!can.createInvoices(user)) redirect(`/sales/quotations/${id}`);
    // A permission check does not cover a read-only user or a suspended
    // workspace, and this creates a financial document.
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const quotation = await prisma.quotation.findFirst({
      where: {
        id,
        orgId,
        convertedToInvoiceId: null,
        ...branchWhere(user),
        ...(!can.viewAllSales(user) && !can.approveInvoices(user) ? { createdById: user.id } : {}),
      },
      select: { id: true },
    });
    if (!quotation) redirect(`/sales/quotations/${id}`);

    const invoice = await prisma.$transaction(async (tx) => (
      ensureInvoiceFromQuotation(tx, { orgId, quotationId: id, currency: org.baseCurrency, actorId: user.id })
    )).catch((e) => {
      if (e instanceof StockRefused) redirect(flashError(`/sales/quotations/${id}`, e.message));
      throw e;
    });
    if (invoice) {
      await writeSystemAuditEvent({
        orgId,
        actorUserId: user.id,
        entityType: "Invoice",
        entityId: invoice.id,
        action: "QUOTATION_CONVERTED_TO_INVOICE",
        summary: `Quotation converted to ${invoice.invoiceNumber}`,
      });
      revalidatePath("/documents/invoices");
      revalidatePath("/documents/quotations");
      redirect(flash(`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}?pay=1`, "Quotation converted to invoice"));
    }
    redirect(`/sales/quotations/${id}`);
  }

  async function acceptAndInvoiceAction() {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "SALES");
    if (!can.approveQuotations(user) || !can.createInvoices(user)) redirect(`/sales/quotations/${id}`);
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    // Accept implicitly, then convert — collapses SENT → (accept) → ACCEPTED →
    // (convert) into one click. updateQuotationStatus validates the transition.
    try {
      await updateQuotationStatus(id, "ACCEPTED");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not accept the quotation";
      redirect(`/sales/quotations/${id}?editError=${encodeURIComponent(msg)}`);
    }

    const quotation = await prisma.quotation.findFirst({
      where: {
        id,
        orgId,
        convertedToInvoiceId: null,
        ...branchWhere(user),
        ...(!can.viewAllSales(user) && !can.approveInvoices(user) ? { createdById: user.id } : {}),
      },
      select: { id: true },
    });
    if (!quotation) redirect(`/sales/quotations/${id}`);

    const invoice = await prisma.$transaction(async (tx) => (
      ensureInvoiceFromQuotation(tx, { orgId, quotationId: id, currency: org.baseCurrency, actorId: user.id })
    )).catch((e) => {
      if (e instanceof StockRefused) redirect(flashError(`/sales/quotations/${id}`, e.message));
      throw e;
    });
    if (invoice) {
      await writeSystemAuditEvent({
        orgId,
        actorUserId: user.id,
        entityType: "Invoice",
        entityId: invoice.id,
        action: "QUOTATION_CONVERTED_TO_INVOICE",
        summary: `Quotation accepted & converted to ${invoice.invoiceNumber}`,
      });
      revalidatePath("/documents/invoices");
      revalidatePath("/documents/quotations");
      redirect(flash(`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}?pay=1`, "Saved"));
    }
    redirect(`/sales/quotations/${id}`);
  }
  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const cellInput =
    "w-full min-w-0 rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const boxLabel = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const iconBtn =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)]";
  const iconBtnDanger =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 text-[var(--ink-muted)]/40 transition hover:border-red-400/40 hover:text-red-500";
  const showEdit = canEditDraft && (filters.edit === "1" || Boolean(filters.editError));

  const timeline: Array<{ label: string; value: string; valueClass?: string }> = [
    { label: "Created", value: formatEATDateTime(quotation.createdAt) },
    ...(quotation.sentAt ? [{ label: "Sent", value: formatEATDateTime(quotation.sentAt) }] : []),
    ...(quotation.acceptedAt ? [{ label: "Accepted", value: formatEATDateTime(quotation.acceptedAt), valueClass: "text-emerald-600" }] : []),
    ...(quotation.rejectedAt ? [{ label: "Rejected", value: formatEATDateTime(quotation.rejectedAt), valueClass: "text-red-600" }] : []),
    ...(quotation.approvedBy ? [{ label: "Approved by", value: quotation.approvedBy.name }] : []),
    ...(recipientAddress ? [{ label: "Client address", value: recipientAddress }] : []),
  ];

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      <RecordAddress kind="quotation" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/sales?tab=quotations"
        title={quotation.quoteNumber}
        status={{ label: quotation.status, tone: toneFor(QUOTATION_STATUS_TONES, quotation.status) }}
        secondary={
          <>
            <Button href={pdfHref} external target="_blank" rel="noreferrer" variant="secondary" size="sm">Download PDF</Button>
            <ShareButton url={pdfHref} />
            {canEditDraft ? (
              <Button
                href={showEdit ? `/sales/quotations/${linkRef(quotation.quoteNumber, quotation.id)}` : `/sales/quotations/${linkRef(quotation.quoteNumber, quotation.id)}?edit=1`}
                variant={showEdit ? "ghost" : "secondary"}
                size="sm"
              >
                {showEdit ? "Close" : "Edit"}
              </Button>
            ) : null}
          </>
        }
        overflow={
          <RowActionsMenu label={`Quotation actions for ${quotation.quoteNumber}`}>
              <div className="py-1 text-left">
                <MenuActionLink href={pdfHref} external icon="quote" tone="accent">
                  Download PDF
                </MenuActionLink>
                {quotation.job ? (
                  <MenuActionLink href={`/jobs/${linkRef(quotation.job.jobNumber, quotation.job.id)}`} icon="job">
                    Open job
                  </MenuActionLink>
                ) : null}
              </div>
              <MenuSection label="Share" />
              {emailTo ? (
                <form action={shareEmailAction}>
                  <MenuActionButton icon="open">Send by email</MenuActionButton>
                </form>
              ) : null}
              {recipientPhone ? (
                <form action={shareWhatsAppAction}>
                  <MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton>
                </form>
              ) : null}
              <MenuSharePdfButton href={pdfHref} />
              {canSend || canAccept || canReject ? <MenuSection label="Status" /> : null}
              {canSend ? (
                <div className="px-3 py-1.5">
                  <form action={sendAction}>
                    <MenuActionButton icon="save" tone="accent">Send to client</MenuActionButton>
                  </form>
                </div>
              ) : null}
              {canAcceptAndInvoice ? (
                <div className="px-3 py-1.5">
                  <form action={acceptAndInvoiceAction}>
                    <MenuActionButton icon="invoice" tone="accent">Accept and invoice</MenuActionButton>
                  </form>
                </div>
              ) : null}
              {canAccept ? (
                <div className="px-3 py-1.5">
                  <form action={acceptAction}>
                    <MenuActionButton icon="save" tone="success">Mark accepted</MenuActionButton>
                  </form>
                </div>
              ) : null}
              {canReject ? (
                <div className="px-3 py-1.5">
                  <form action={rejectAction}>
                    <MenuActionButton icon="close" tone="danger">Mark rejected</MenuActionButton>
                  </form>
                </div>
              ) : null}
              {canConvert ? (
                <>
                  <MenuSection label="Convert" />
                  <div className="px-3 py-1.5">
                    <form action={convertToInvoiceAction}>
                      <MenuActionButton icon="invoice" tone="accent">Convert to invoice</MenuActionButton>
                    </form>
                  </div>
                </>
              ) : quotation.convertedToInvoiceId ? (
                <>
                  <MenuSection label="Invoice" />
                  <MenuActionLink href={convertedInvoiceHref} icon="invoice" tone="success">
                    Open invoice
                  </MenuActionLink>
                </>
              ) : null}
            </RowActionsMenu>
        }
      />

      {filters.editError ? (
        <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">{filters.editError}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
      <section className={`${cardClass} px-4 py-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <QuotationStages status={quotation.status} converted={!!quotation.convertedToInvoiceId} />
          {/* Contextual next step — the one action that moves this quote forward. */}
          {canSend ? (
            <form action={sendAction}><SubmitButton size="sm" pendingLabel="Sending…" className="font-bold">Send to client</SubmitButton></form>
          ) : canRenew ? (
            <form action={renewAction} className="flex flex-wrap items-center gap-2">
              <label htmlFor="quote-renew-until" className="text-xs text-[var(--ink-muted)]">This has run out. Pick a new good-until date:</label>
              <input name="validUntil" type="date" required min={eatDateKey(new Date(), zone)} defaultValue={renewDefault} id="quote-renew-until" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 text-xs text-[var(--ink)]" />
              <SubmitButton size="sm" pendingLabel="Renewing…" className="font-bold" name="mode" value="renew">Renew as is</SubmitButton>
              <SubmitButton variant="ghost" size="sm" pendingLabel="Reopening…" name="mode" value="edit">Reopen to edit</SubmitButton>
            </form>
          ) : canAccept ? (
            <div className="flex items-center gap-2">
              {canAcceptAndInvoice ? (
                <>
                  <form action={acceptAndInvoiceAction}><SubmitButton size="sm" pendingLabel="Invoicing…" className="font-bold">Accept &amp; invoice</SubmitButton></form>
                  <form action={acceptAction}><SubmitButton variant="ghost" size="sm" pendingLabel="…">Just accept</SubmitButton></form>
                </>
              ) : (
                <form action={acceptAction}><SubmitButton size="sm" pendingLabel="Saving…" className="font-bold">Mark accepted</SubmitButton></form>
              )}
              {canReject ? <form action={rejectAction}><SubmitButton variant="ghost" size="sm" pendingLabel="…">Reject</SubmitButton></form> : null}
            </div>
          ) : canConvert ? (
            <form action={convertToInvoiceAction}><SubmitButton size="sm" pendingLabel="Converting…" className="font-bold">Convert to invoice</SubmitButton></form>
          ) : quotation.convertedToInvoiceId ? (
            <Button href={convertedInvoiceHref} variant="secondary" size="sm">Open invoice</Button>
          ) : null}
        </div>
      </section>
      {/* -- Edit draft -- */}
      {showEdit ? (
        <section className={cardClass}>
          <div className={cardHead}>Change this draft</div>
          <form action={updateDetailsAction} className="grid items-end gap-3 p-3 md:grid-cols-[minmax(0,160px)_minmax(0,160px)_minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <label htmlFor="quote-edit-issue-date" className={boxLabel}>Date on it</label>
              <input
                id="quote-edit-issue-date"
                type="date"
                name="issueDate"
                defaultValue={eatDateKey((quotation.issueDate ?? quotation.createdAt))}
                className={field}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="quote-edit-valid-until" className={boxLabel}>Good until</label>
              <input
                id="quote-edit-valid-until"
                type="date"
                name="validUntil"
                defaultValue={quotation.validUntil ? eatDateKey(quotation.validUntil) : ""}
                className={field}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="quote-edit-notes" className={boxLabel}>Notes</label>
              <input id="quote-edit-notes" name="notes" defaultValue={quotation.notes ?? ""} className={field} />
            </div>
            <SubmitButton variant="secondary" size="sm">Save</SubmitButton>
          </form>
          <form action={deleteAction} className="border-t border-[var(--line)] px-3 py-2.5">
            <SubmitButton variant="danger" size="sm">Delete draft</SubmitButton>
          </form>
        </section>
      ) : null}

      {/* -- Line items -- */}
      <section className={cardClass}>
        <div className={cardHead}>Items</div>

        {canEditDraft ? (
          <form action={addItemAction} className="grid items-end gap-3 border-b border-[var(--line)] p-3 md:grid-cols-[minmax(0,1fr)_88px_128px_96px_auto]">
            <div className="min-w-0">
              <label htmlFor="quote-add-description" className={boxLabel}>New item</label>
              <input id="quote-add-description" name="description" className={field} />
            </div>
            <div className="min-w-0">
              <label htmlFor="quote-add-quantity" className={boxLabel}>How many</label>
              <input id="quote-add-quantity" name="quantity" type="number" min="1" step="any" defaultValue="1" className={field} />
            </div>
            <div className="min-w-0">
              <label htmlFor="quote-add-price" className={boxLabel}>Price each</label>
              <input id="quote-add-price" name="unitPrice" type="number" min="0" step="any" defaultValue="0" className={field} />
            </div>
            {canOverrideDiscount ? (
              <div className="min-w-0">
                <label htmlFor="quote-add-discount" className={boxLabel}>Discount %</label>
                <input id="quote-add-discount" name="discount" type="number" min="0" max="100" step="any" defaultValue="0" className={field} />
              </div>
            ) : <input type="hidden" name="discount" value="0" />}
            <SubmitButton variant="secondary" size="sm" className="px-4">Add</SubmitButton>
          </form>
        ) : null}

        <DataTable
          frameless
          dense
          rows={quotation.items}
          getRowKey={(item) => item.id}
          empty="No items yet."
          columns={[
            {
              key: "description",
              header: "Item",
              cell: (item, _i, v) =>
                canEditDraft ? (
                  <input form={`quote-item-${v}-${item.id}`} name="description" defaultValue={item.description} aria-label="Item" className={cellInput} />
                ) : item.description,
            },
            {
              key: "qty",
              header: "How many",
              align: "right",
              headerClassName: "w-24",
              className: "w-24 whitespace-nowrap tabular-nums",
              cell: (item, _i, v) =>
                canEditDraft ? (
                  <input form={`quote-item-${v}-${item.id}`} name="quantity" type="number" min="1" step="any" defaultValue={item.quantity} aria-label="How many" className={`${cellInput} text-right`} />
                ) : item.quantity,
            },
            {
              key: "unitPrice",
              header: "Price each",
              align: "right",
              headerClassName: "w-36",
              className: "w-36 whitespace-nowrap tabular-nums",
              cell: (item, _i, v) =>
                canEditDraft ? (
                  <input form={`quote-item-${v}-${item.id}`} name="unitPrice" type="number" min="0" step="any" defaultValue={item.unitPrice} aria-label="Price each" className={`${cellInput} text-right`} />
                ) : formatMoney(item.unitPrice, currency),
            },
            {
              key: "discount",
              header: "Discount %",
              align: "right",
              headerClassName: "w-24",
              className: "w-24 whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
              cell: (item, _i, v) =>
                canEditDraft && canOverrideDiscount ? (
                  <input form={`quote-item-${v}-${item.id}`} name="discount" type="number" min="0" max="100" step="any" defaultValue={item.discount} aria-label="Discount percent" className={`${cellInput} text-right`} />
                ) : item.discount > 0 ? `${item.discount}%` : <span className="opacity-30">&mdash;</span>,
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums",
              cell: (item) => formatMoney(item.lineTotal, currency),
            },
          ]}
          actions={
            canEditDraft
              ? (item, _ai, v) => (
                  <div className="flex items-center justify-end gap-1.5">
                    <form id={`quote-item-${v}-${item.id}`} action={updateItemAction}>
                      <input type="hidden" name="itemId" value={item.id} />
                      {!canOverrideDiscount ? <input type="hidden" name="discount" value="0" /> : null}
                      <SubmitButton bare title="Save line" aria-label="Save line" className={iconBtn}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="20 6 9 17 4 12"/></svg>
                      </SubmitButton>
                    </form>
                    <form action={removeItemAction}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <SubmitButton bare title="Remove line" aria-label="Remove line" className={iconBtnDanger}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
                      </SubmitButton>
                    </form>
                  </div>
                )
              : undefined
          }
          renderMobileCard={(item) =>
            canEditDraft ? (
              <div className="space-y-2 px-4 py-3">
                <form action={updateItemAction} className="space-y-2">
                  <input type="hidden" name="itemId" value={item.id} />
                  {!canOverrideDiscount ? <input type="hidden" name="discount" value="0" /> : null}
                  <label className="block">
                    <span className={boxLabel}>Item</span>
                    <input name="description" defaultValue={item.description} className={cellInput} />
                  </label>
                  <div className={`grid gap-2 ${canOverrideDiscount ? "grid-cols-3" : "grid-cols-2"}`}>
                    <label className="block min-w-0">
                      <span className={boxLabel}>How many</span>
                      <input name="quantity" type="number" min="1" step="any" defaultValue={item.quantity} className={`${cellInput} text-right`} />
                    </label>
                    <label className="block min-w-0">
                      <span className={boxLabel}>Price each</span>
                      <input name="unitPrice" type="number" min="0" step="any" defaultValue={item.unitPrice} className={`${cellInput} text-right`} />
                    </label>
                    {canOverrideDiscount ? (
                      <label className="block min-w-0">
                        <span className={boxLabel}>Discount %</span>
                        <input name="discount" type="number" min="0" max="100" step="any" defaultValue={item.discount} className={`${cellInput} text-right`} />
                      </label>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[0.8125rem] text-[var(--ink-muted)]">Total <span className="font-bold tabular-nums text-[var(--ink)]">{formatMoney(item.lineTotal, currency)}</span></p>
                    <SubmitButton variant="secondary" size="sm">Save line</SubmitButton>
                  </div>
                </form>
                <form action={removeItemAction} className="flex justify-end">
                  <input type="hidden" name="itemId" value={item.id} />
                  <SubmitButton variant="ghost" size="sm">Remove line</SubmitButton>
                </form>
              </div>
            ) : (
              <div className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                  <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(item.lineTotal, currency)}</p>
                </div>
                <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                  {item.quantity} at {formatMoney(item.unitPrice, currency)} each{item.discount > 0 ? `, ${item.discount}% off` : ""}
                </p>
              </div>
            )
          }
        />

        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-[var(--line)] bg-[var(--panel-strong)]/40 px-4 py-2.5 text-[0.75rem] text-[var(--ink-muted)]">
          {quotation.discountAmount > 0 ? <span>Discount <span className="font-semibold text-red-600 dark:text-red-400">-{formatMoney(quotation.discountAmount, currency)}</span></span> : null}
          {quotation.vatAmount > 0 ? (
            <span>
              {taxDisplayLabel}{taxDisplayRate !== null ? ` (${taxDisplayRate}%)` : ""}{" "}
              <span className="font-semibold text-[var(--ink)]">{formatMoney(quotation.vatAmount, currency)}</span>
            </span>
          ) : null}
          <span className="text-[0.8125rem]">Total <span className="font-bold tabular-nums text-[var(--ink)]">{formatMoney(quotation.totalAmount, currency)}</span></span>
        </div>
      </section>

        </div>

        <RecordSummaryRail
          headline={{ label: "Total", value: formatMoney(quotation.totalAmount, currency) }}
          rows={[
            ...(quotation.discountAmount > 0 ? [{ label: "Discount", value: `-${formatMoney(quotation.discountAmount, currency)}` }] : []),
            ...(quotation.vatAmount > 0 ? [{ label: `${taxDisplayLabel}${taxDisplayRate !== null ? ` (${taxDisplayRate}%)` : ""}`, value: formatMoney(quotation.vatAmount, currency) }] : []),
            { label: "Date on it", value: formatEATDate(quotation.issueDate ?? quotation.createdAt) },
            { label: "Good until", value: quotation.validUntil ? (isExpired ? `${formatEATDate(quotation.validUntil)} (expired)` : formatEATDate(quotation.validUntil)) : "No end date" },
            { label: "Made by", value: quotation.createdBy?.name ?? "Not recorded" },
          ]}
          party={{ title: "Who it is for", name: recipientName ?? "Nobody chosen yet", lines: [recipientAddress] }}
          related={[
            ...(quotation.lead ? [{ label: "Lead", href: `/sales/leads/${shortId(quotation.lead.id)}`, sub: quotation.lead.fullName }] : []),
            ...(quotation.job ? [{ label: quotation.job.jobNumber, href: `/jobs/${linkRef(quotation.job.jobNumber, quotation.job.id)}`, sub: "Repair job" }] : []),
            ...(quotation.convertedToInvoiceId ? [{ label: "Invoice created", href: convertedInvoiceHref, tone: "success" as const }] : []),
          ]}
          activity={timeline.map((t) => ({ label: t.label, at: t.value }))}
        />
      </div>

      {quotation.notes ? (
        <section className={cardClass}>
          <div className={cardHead}>Notes</div>
          <p className="whitespace-pre-wrap px-4 py-3 text-[0.8125rem] text-[var(--ink)]">{quotation.notes}</p>
        </section>
      ) : null}
    </div>
  );
}
