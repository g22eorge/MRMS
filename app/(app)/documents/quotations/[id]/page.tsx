export const dynamic = "force-dynamic";

// The one page for a quotation. Sales and Documents both open it; the old
// Sales address (/sales/quotations/[id]) forwards here.

import { costsFor } from "@/lib/inventory/cost-privacy";
import { flash, flashError } from "@/lib/flash";
import { StockRefused } from "@/lib/inventory/stock";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { clientDisplayName } from "@/lib/client-name";
import { quotationCustomerFixed } from "@/lib/billing/document-customer";
import { prisma, toClientSafe } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { requireOrgSession } from "@/lib/org-context";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { recordOnUserBranch } from "../../branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { can } from "@/lib/permissions";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDate, formatEATDateTime, eatDateKey } from "@/lib/date-eat";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import { DataTable } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { sanitizeText } from "@/lib/sanitize";
import {
  addQuotationItem,
  deleteQuotation,
  removeQuotationItem,
  renewQuotation,
  updateQuotationDetails,
  updateQuotationItem,
  updateQuotationStatus,
} from "@/app/(app)/sales/actions";
import { QuotationStages } from "@/components/documents/QuotationStages";
import { shareQuotationDocument } from "@/lib/notifications/share-document";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { creditAllowedSummary, creditLimitMessage } from "@/lib/commercial/credit-limit";
import { quotationOverCredit } from "@/lib/commercial/quotation-credit";
import { parseSerials } from "@/lib/inventory/serials";
import { ensureInvoiceFromQuotation, quotationCanConvert } from "@/lib/commercial/document-workflow";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import {
  MenuActionButton,
  MenuActionLink,
  MenuDestructiveRow,
  MenuSection,
  MenuSharePdfButton,
  RowActionsMenu,
} from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { PartPickerField } from "@/components/forms/PartPickerField";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { quotationHasExpired } from "@/lib/sales/quotation-expiry";
import { loadOrgZone } from "@/lib/org-zone";

const QUOTATION_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  SENT: "sky",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED: "slate",
  VOID: "danger",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Pending",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  VOID: "Void",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-3 text-[0.6875rem] font-bold text-[var(--ink-muted)]";
const editLabel = "text-[0.625rem] font-bold text-[var(--ink-muted)]";
const editInput = "mt-1 h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50";
const fieldLabel = "mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]";

/** Ties the line-item inputs to the "Save changes" form they submit with. */
const EDIT_FORM_ID = "quotation-edit-form";

/** What the "Before invoicing" card sends: the units sold, by line, and an administrator's yes. */
async function readInvoicing(formData: FormData, who: { quotationId: string; role: string; orgId: string; baseCurrency: string }) {
  const overLimit = await quotationOverCredit(who);
  if (overLimit && !(who.role === "ADMIN" && String(formData.get("allowOverCredit") ?? "") === "1")) {
    redirect(flashError(`/documents/quotations/${who.quotationId}`, creditLimitMessage(overLimit, who.baseCurrency)));
  }
  const serials: Record<string, string[]> = {};
  for (const [key, value] of formData.entries()) if (key.startsWith("serials_")) serials[key.slice("serials_".length)] = parseSerials(String(value));
  return { serials, overLimit };
}

export default async function QuotationDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { user } = await getCurrentUserRole();
  if (!canOpenPage("/documents/quotations", user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;

  const { id: ref } = await params;
  const id = await recordId("quotation", ref, orgId);
  const sp = await searchParams;

  const quotation = await prisma.quotation.findFirst({
    // Sales staff and technicians open only the quotations they raised.
    where: { id, orgId, ...branchWhere(user), ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) },
    select: {
      id: true,
      quoteNumber: true,
      status: true,
      currency: true,
      totalAmount: true,
      issueDate: true,
      validUntil: true,
      notes: true,
      discountAmount: true,
      vatAmount: true,
      taxRate: true,
      taxLabel: true,
      createdAt: true,
      sentAt: true,
      acceptedAt: true,
      rejectedAt: true,
      convertedToInvoiceId: true,
      customerName: true,
      createdBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      lead: { select: { id: true, fullName: true, phone: true, email: true } },
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true } },
      job: { select: { id: true, jobNumber: true, brand: true, model: true, client: { select: { phone: true, email: true } } } },
      items: { select: { id: true, partId: true, description: true, quantity: true, unitPrice: true, discount: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!quotation) redirect("/documents/quotations");

  const org = await prisma.organization.findFirst({ where: { id: orgId }, select: { baseCurrency: true } });
  // The quotation's own currency: a quote priced in dollars reads in dollars.
  const currency = normalizeCurrency(quotation.currency, normalizeCurrency(org?.baseCurrency, "UGX"));
  const subtotal = quotation.items.reduce((sum, item) => sum + item.lineTotal, 0);
  const total = quotation.totalAmount || subtotal;

  // The convert target may be stored as an invoice id (canonical) or, from older
  // rows, an invoice number — resolve either so the related link is reliable.
  const convertedInvoice = quotation.convertedToInvoiceId
    ? await prisma.invoice.findFirst({
        where: { orgId, ...branchWhere(user), OR: [{ id: quotation.convertedToInvoiceId }, { invoiceNumber: quotation.convertedToInvoiceId }] },
        select: { id: true, invoiceNumber: true },
      })
    : null;
  const convertedInvoiceHref = convertedInvoice ? `/documents/invoices/${convertedInvoice.id}` : null;

  const [zone, orgTrade] = await Promise.all([loadOrgZone(orgId), loadOrgTrade(orgId)]);
  const isVoid = quotation.status === "VOID";
  const isExpired = quotationHasExpired(quotation, new Date(), zone);
  const converted = Boolean(quotation.convertedToInvoiceId);
  // Governance: a quotation is only editable while it is still a DRAFT and has
  // not been converted to an invoice. Once sent/accepted/converted it is locked.
  const canEdit = can.createQuotations(user) && quotation.status === "DRAFT" && !converted;
  // Admins can change the customer name printed on any quotation that is not
  // void, sent or converted included (except on the free plan, where a sent one is
  // fixed); everything else stays draft-only.
  const canRenameCustomer = user.role === "ADMIN" && quotation.status !== "VOID" && !(await quotationCustomerFixed(orgId, quotation));
  const isEdit = sp?.edit === "1" && (canEdit || canRenameCustomer);
  const editingLines = isEdit && canEdit;
  // Only needed while editing, and only active stock is offerable.
  const parts = editingLines
    ? await prisma.part.findMany({
        where: { orgId, isActive: true },
        orderBy: { name: "asc" },
        take: 500,
        select: { id: true, sku: true, name: true, sellingPrice: true, unitCost: true, qtyOnHand: true },
      }).then(costsFor(user))
    : [];

  const canMarkSent = can.createQuotations(user) && quotation.status === "DRAFT" && !converted;
  const canAccept = can.approveQuotations(user) && !isExpired && !converted && ["DRAFT", "SENT", "REJECTED"].includes(quotation.status);
  const canAcceptAndInvoice = canAccept && can.createInvoices(user);
  const canReject = can.createQuotations(user) && quotation.status === "SENT" && !converted;
  const canRenew = can.createQuotations(user) && isExpired && !converted && !isVoid;
  const renewDefault = eatDateKey(new Date(Date.now() + 14 * 86_400_000), zone);
  // The converter holds the status rule; this only decides whether to offer it.
  const canConvert = can.createInvoices(user) && !convertedInvoice && !converted && !isVoid && quotationCanConvert(quotation.status);
  const canDelete = ["ADMIN", "OPS"].includes(user.role);
  const canDeleteDraft = !canDelete && canEdit;

  // Who it goes to: the repair's client, else the client, else the lead.
  const recipientPhone = quotation.job?.client?.phone ?? quotation.client?.phone ?? quotation.lead?.phone ?? "";
  const recipientEmail = quotation.job?.client?.email ?? quotation.client?.email ?? quotation.lead?.email ?? "";
  const canShare = !isVoid && quotation.status !== "REJECTED";
  const recipientName = quotation.customerName
    ?? (quotation.client ? clientDisplayName(quotation.client) : null)
    ?? quotation.lead?.fullName
    ?? null;

  async function sendWhatsAppAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, ["INVOICING", "SALES"]);
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/quotations", actor)) return;
    if (ownDocumentsOnly(actor) && !(await prisma.quotation.findFirst({ where: { id, orgId: actorOrg, createdById: actor.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) return;
    const ok = await shareQuotationDocument({ orgId: actorOrg, quotationId: id, channel: "whatsapp" });
    revalidatePath("/documents/quotations");
    redirect(ok ? flash(`/documents/quotations/${id}`, "Quotation sent by WhatsApp") : flashError(`/documents/quotations/${id}`, "Not sent. Check the phone number and the WhatsApp settings."));
  }
  async function sendEmailAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, ["INVOICING", "SALES"]);
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/quotations", actor)) return;
    if (ownDocumentsOnly(actor) && !(await prisma.quotation.findFirst({ where: { id, orgId: actorOrg, createdById: actor.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) return;
    const ok = await shareQuotationDocument({ orgId: actorOrg, quotationId: id, channel: "email" });
    revalidatePath("/documents/quotations");
    redirect(ok ? flash(`/documents/quotations/${id}`, "Quotation emailed") : flashError(`/documents/quotations/${id}`, "Not sent. Check the email address and the email settings."));
  }

  async function statusAction(formData: FormData) {
    "use server";
    const next = String(formData.get("status") ?? "");
    if (!["SENT", "ACCEPTED", "REJECTED"].includes(next)) redirect(`/documents/quotations/${id}`);
    try {
      await updateQuotationStatus(id, next as "SENT" | "ACCEPTED" | "REJECTED");
    } catch (e) {
      redirect(flashError(`/documents/quotations/${id}`, e instanceof Error ? e.message : "Could not change the quotation"));
    }
    revalidatePath("/documents/quotations");
    redirect(`/documents/quotations/${id}`);
  }

  async function renewAction(formData: FormData) {
    "use server";
    const edit = formData.get("mode") === "edit";
    try {
      await renewQuotation(id, String(formData.get("validUntil") ?? ""), { edit });
    } catch (e) {
      redirect(flashError(`/documents/quotations/${id}`, e instanceof Error ? e.message : "Could not renew the quotation"));
    }
    redirect(flash(edit ? `/documents/quotations/${id}?edit=1` : `/documents/quotations/${id}`, edit ? "Reopened as a draft" : "Quotation renewed"));
  }

  async function convertToInvoiceAction(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrg, org: actorOrgRec } = await requireOrgSession();
    await assertModule(actorOrg, ["INVOICING", "SALES"]);
    if (!can.createInvoices(actor)) redirect("/dashboard");
    // Creating an invoice must stop for a read-only user and for a suspended
    // workspace. can.createInvoices covers neither.
    assertOrgCanMutate({ access: actorOrgRec.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) redirect("/documents/quotations");
    const orgRec = await prisma.organization.findUnique({ where: { id: actorOrg }, select: { baseCurrency: true } });
    const cur = normalizeCurrency(orgRec?.baseCurrency, "UGX");
    const { serials, overLimit } = await readInvoicing(formData, { quotationId: id, role: actor.role, orgId: actorOrg, baseCurrency: cur });
    const invoice = await prisma.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId: actorOrg, quotationId: id, currency: cur, actorId: actor.id, serials })).catch((e) => {
      if (e instanceof StockRefused) redirect(flashError(`/documents/quotations/${id}`, e.message));
      throw e;
    });
    revalidatePath("/documents/quotations");
    if (invoice) {
      await writeSystemAuditEvent({
        orgId: actorOrg,
        actorUserId: actor.id,
        entityType: "Invoice",
        entityId: invoice.id,
        action: "QUOTATION_CONVERTED_TO_INVOICE",
        summary: `Quotation converted to ${invoice.invoiceNumber}`,
      });
      if (overLimit) {
        await writeSystemAuditEvent({
          orgId: actorOrg, actorUserId: actor.id, entityType: "Invoice", entityId: invoice.id, action: "CREDIT_LIMIT_ALLOWED",
          summary: creditAllowedSummary(overLimit, cur, `Invoice ${invoice.invoiceNumber}`),
        });
      }
      revalidatePath("/documents/invoices");
      redirect(flash(`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}`, "Quotation converted to invoice"));
    }
    redirect(`/documents/quotations/${id}`);
  }

  async function acceptAndInvoiceAction(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrg, org: actorOrgRec } = await requireOrgSession();
    await assertModule(actorOrg, ["INVOICING", "SALES"]);
    if (!can.approveQuotations(actor) || !can.createInvoices(actor)) redirect(`/documents/quotations/${id}`);
    assertOrgCanMutate({ access: actorOrgRec.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) redirect("/documents/quotations");

    const orgRec = await prisma.organization.findUnique({ where: { id: actorOrg }, select: { baseCurrency: true } });
    const cur = normalizeCurrency(orgRec?.baseCurrency, "UGX");
    const { serials, overLimit } = await readInvoicing(formData, { quotationId: id, role: actor.role, orgId: actorOrg, baseCurrency: cur });
    // Accept, then convert: one click where the client has said yes.
    // updateQuotationStatus checks the transition.
    try {
      await updateQuotationStatus(id, "ACCEPTED");
    } catch (e) {
      redirect(flashError(`/documents/quotations/${id}`, e instanceof Error ? e.message : "Could not accept the quotation"));
    }
    const invoice = await prisma.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId: actorOrg, quotationId: id, currency: cur, actorId: actor.id, serials })).catch((e) => {
      if (e instanceof StockRefused) redirect(flashError(`/documents/quotations/${id}`, e.message));
      throw e;
    });
    revalidatePath("/documents/quotations");
    if (invoice) {
      await writeSystemAuditEvent({
        orgId: actorOrg,
        actorUserId: actor.id,
        entityType: "Invoice",
        entityId: invoice.id,
        action: "QUOTATION_CONVERTED_TO_INVOICE",
        summary: `Quotation accepted & converted to ${invoice.invoiceNumber}`,
      });
      if (overLimit) {
        await writeSystemAuditEvent({
          orgId: actorOrg, actorUserId: actor.id, entityType: "Invoice", entityId: invoice.id, action: "CREDIT_LIMIT_ALLOWED",
          summary: creditAllowedSummary(overLimit, cur, `Invoice ${invoice.invoiceNumber}`),
        });
      }
      revalidatePath("/documents/invoices");
      redirect(flash(`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}?pay=1`, "Accepted and invoiced"));
    }
    redirect(`/documents/quotations/${id}`);
  }

  async function deleteQuotationAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
    await assertModule(actorOrg, ["INVOICING", "SALES"]);
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!["ADMIN", "OPS"].includes(actor.role)) redirect("/dashboard");
    await prisma.quotation.deleteMany({ where: { id, orgId: actorOrg, ...branchWhere(actor) } });
    revalidatePath("/documents/quotations");
    redirect(flash("/documents/quotations", "Quotation deleted"));
  }

  async function deleteDraftAction() {
    "use server";
    // Its raiser may delete a draft; deleteQuotation checks that it is one.
    await deleteQuotation(id);
  }

  const status: { label: string; tone: BadgeTone } = {
    label: STATUS_LABEL[quotation.status] ?? quotation.status,
    tone: QUOTATION_STATUS_TONES[quotation.status] ?? "neutral",
  };

  // Units to name, or a credit limit to pass, are settled in a card first.
  const invoicing = canAcceptAndInvoice || canConvert;
  const baseCurrency = normalizeCurrency(org?.baseCurrency, "UGX");
  const overLimit = invoicing ? await quotationOverCredit({ orgId, quotationId: id, baseCurrency }) : null;
  const serialParts = invoicing
    ? await prisma.part.findMany({
        where: { orgId, trackSerials: true, id: { in: quotation.items.flatMap((item) => (item.partId ? [item.partId] : [])) } },
        select: { id: true, saleUomFactor: true },
      })
    : [];
  const serialLines = quotation.items.flatMap((item) => {
    const part = serialParts.find((p) => p.id === item.partId);
    return part ? [{ id: item.id, partId: part.id, description: item.description, units: item.quantity * (part.saleUomFactor ?? 1) }] : [];
  });
  const settleFirst = invoicing && (Boolean(overLimit) || serialLines.length > 0);

  // One main button: the step that moves this quotation on. A draft is sent
  // the way the client can be reached; one handed over in person is marked sent.
  const sendsBy: "whatsapp" | "email" | "mark" | null = canMarkSent
    ? (recipientPhone ? "whatsapp" : recipientEmail ? "email" : "mark")
    : null;
  const primaryKind: "send" | "acceptInvoice" | "accept" | "convert" | "invoice" | null = sendsBy
    ? "send"
    : canAcceptAndInvoice ? "acceptInvoice"
    : canAccept ? "accept"
    : canConvert ? "convert"
    : convertedInvoiceHref ? "invoice"
    : null;

  const primary =
    primaryKind === "send" ? (
      sendsBy === "whatsapp" ? (
        <form action={sendWhatsAppAction} className="inline"><SubmitButton size="sm" pendingLabel="Sending…" className="font-bold">Send by WhatsApp</SubmitButton></form>
      ) : sendsBy === "email" ? (
        <form action={sendEmailAction} className="inline"><SubmitButton size="sm" pendingLabel="Sending…" className="font-bold">Send by email</SubmitButton></form>
      ) : (
        <form action={statusAction} className="inline"><input type="hidden" name="status" value="SENT" /><SubmitButton size="sm" pendingLabel="Saving…" className="font-bold">Mark as sent</SubmitButton></form>
      )
    ) : settleFirst && (primaryKind === "acceptInvoice" || primaryKind === "convert") ? null // The card just below has the button.
    : primaryKind === "acceptInvoice" ? (
      <form action={acceptAndInvoiceAction} className="inline"><SubmitButton size="sm" pendingLabel="Invoicing…" className="font-bold">Accept and invoice</SubmitButton></form>
    ) : primaryKind === "accept" ? (
      <form action={statusAction} className="inline"><input type="hidden" name="status" value="ACCEPTED" /><SubmitButton size="sm" pendingLabel="Saving…" className="font-bold">Mark accepted</SubmitButton></form>
    ) : primaryKind === "convert" ? (
      <form action={convertToInvoiceAction} className="inline"><SubmitButton size="sm" pendingLabel="Converting…" className="font-bold">Convert to invoice</SubmitButton></form>
    ) : primaryKind === "invoice" && convertedInvoiceHref ? (
      <Button href={convertedInvoiceHref} size="sm">Open invoice</Button>
    ) : null;

  const pdfHref = `/api/quotations/${quotation.id}`;
  const recordHref = `/documents/quotations/${linkRef(quotation.quoteNumber, quotation.id)}`;
  const secondary = (
    <>
      {/* Quotation PDF is served by the [id] route's GET — there is no /pdf subroute. */}
      <Button href={pdfHref} external target="_blank" rel="noreferrer" variant="secondary" size="sm">Download PDF</Button>
      {(canEdit || canRenameCustomer) && !isEdit ? (
        <Button href={`${recordHref}?edit=1`} variant="secondary" size="sm">{canEdit ? "Edit" : "Change customer name"}</Button>
      ) : null}
    </>
  );

  const showWhatsApp = canShare && Boolean(recipientPhone) && !(primaryKind === "send" && sendsBy === "whatsapp");
  const showEmail = canShare && Boolean(recipientEmail) && !(primaryKind === "send" && sendsBy === "email");
  const showMarkSent = canMarkSent && sendsBy !== "mark";
  const showJustAccept = canAccept && primaryKind !== "accept";
  const showConvert = canConvert && primaryKind !== "convert" && !settleFirst;

  const overflow = (
    <RowActionsMenu label={`Quotation actions for ${quotation.quoteNumber}`}>
      <MenuSection label="Send" />
      {showWhatsApp ? <form action={sendWhatsAppAction}><MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton></form> : null}
      {showEmail ? <form action={sendEmailAction}><MenuActionButton icon="open">Send by email</MenuActionButton></form> : null}
      <MenuSharePdfButton href={pdfHref} />
      {showMarkSent || showJustAccept || canReject || showConvert ? <MenuSection label="Status" /> : null}
      {showMarkSent ? <form action={statusAction}><input type="hidden" name="status" value="SENT" /><MenuActionButton icon="save">Mark as sent</MenuActionButton></form> : null}
      {showJustAccept ? <form action={statusAction}><input type="hidden" name="status" value="ACCEPTED" /><MenuActionButton icon="save" tone="success">Mark accepted</MenuActionButton></form> : null}
      {canReject ? <form action={statusAction}><input type="hidden" name="status" value="REJECTED" /><MenuActionButton icon="close" tone="danger">Mark rejected</MenuActionButton></form> : null}
      {showConvert ? <form action={convertToInvoiceAction}><MenuActionButton icon="invoice" tone="accent">Convert to invoice</MenuActionButton></form> : null}
      {quotation.job ? (
        <>
          <MenuSection label="Open" />
          <MenuActionLink href={`/jobs/${linkRef(quotation.job.jobNumber, quotation.job.id)}`} icon="job">Open job</MenuActionLink>
        </>
      ) : null}
      {canDelete || canDeleteDraft ? (
        <MenuDestructiveRow>
          <form action={canDelete ? deleteQuotationAction : deleteDraftAction}>
            <ConfirmSubmitButton
              message="Delete this quotation? This cannot be undone."
              confirmLabel="Delete"
              className="flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left text-sm font-semibold text-red-600 dark:text-red-400"
            >
              Delete quotation
            </ConfirmSubmitButton>
          </form>
        </MenuDestructiveRow>
      ) : null}
    </RowActionsMenu>
  );

  const taxLine = quotation.vatAmount > 0
    ? `${quotation.taxLabel ?? "Tax"}${quotation.taxRate !== null && quotation.taxRate !== undefined ? ` (${quotation.taxRate}%)` : ""}`
    : null;
  const rows = [
    { label: "Date on it", value: formatEATDate(quotation.issueDate ?? quotation.createdAt) },
    { label: "Good until", value: quotation.validUntil ? (isExpired ? `${formatEATDate(quotation.validUntil)} (run out)` : formatEATDate(quotation.validUntil)) : "No end date" },
    ...(quotation.discountAmount > 0 ? [{ label: "Discount", value: `− ${formatMoney(quotation.discountAmount, currency)}` }] : []),
    ...(taxLine ? [{ label: taxLine, value: formatMoney(quotation.vatAmount, currency) }] : []),
    { label: "Made by", value: quotation.createdBy?.name ?? "Not recorded" },
  ];

  const related = [
    ...(quotation.lead ? [{ label: "Lead", href: `/sales/leads/${shortId(quotation.lead.id)}`, sub: quotation.lead.fullName }] : []),
    ...(quotation.job ? [{ label: quotation.job.jobNumber, href: `/jobs/${linkRef(quotation.job.jobNumber, quotation.job.id)}`, sub: shownDeviceName(quotation.job.brand, quotation.job.model) || (orgTrade.stages ? "Job" : "Repair job") }] : []),
    ...(convertedInvoice ? [{ label: convertedInvoice.invoiceNumber, href: `/documents/invoices/${linkRef(convertedInvoice.invoiceNumber, convertedInvoice.id)}`, sub: "Invoice" }] : []),
  ];

  const activity = [
    { label: "Created", at: formatEATDateTime(quotation.createdAt) },
    ...(quotation.sentAt ? [{ label: "Sent", at: formatEATDateTime(quotation.sentAt) }] : []),
    ...(quotation.acceptedAt ? [{ label: quotation.approvedBy ? `Accepted by ${quotation.approvedBy.name}` : "Accepted", at: formatEATDateTime(quotation.acceptedAt), tone: "success" as const }] : []),
    ...(quotation.rejectedAt ? [{ label: "Rejected", at: formatEATDateTime(quotation.rejectedAt), tone: "danger" as const }] : []),
  ];

  const party = recipientName
    ? {
        title: "Who it is for",
        name: recipientName,
        phone: recipientPhone || null,
        lines: [recipientEmail || null, quotation.client?.address ?? null],
        href: quotation.client ? `/clients/${shortId(quotation.client.id)}` : quotation.lead ? `/sales/leads/${shortId(quotation.lead.id)}` : undefined,
      }
    : { title: "Who it is for", name: "Nobody chosen yet" };

  const hasDiscount = quotation.items.some((item) => item.discount > 0);

  return (
    <>
      <RecordAddress kind="quotation" id={id} orgId={orgId} />
      <section className="space-y-4 pb-20">
        <RecordActionBar
          backHref="/documents/quotations"
          title={quotation.quoteNumber}
          status={status}
          primary={primary}
          secondary={secondary}
          overflow={overflow}
        />

        {settleFirst ? (
          <form id="before-invoicing" action={canAcceptAndInvoice ? acceptAndInvoiceAction : convertToInvoiceAction} className={`${cardClass} scroll-mt-4 space-y-3 px-4 py-3`}>
            <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">Before invoicing</h2>
            {serialLines.length ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {serialLines.map((line) => (
                  <SerialsBox
                    key={line.id}
                    name={`serials_${line.id}`}
                    units={line.units}
                    from={{ partId: line.partId }}
                    label={`Serial numbers, ${line.description}`}
                    inputClass="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
                  />
                ))}
              </div>
            ) : null}
            {overLimit ? <p className="text-[0.8125rem] text-red-600 dark:text-red-400">{creditLimitMessage(overLimit, baseCurrency)}</p> : null}
            {overLimit && user.role === "ADMIN" ? (
              <label className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--ink)]">
                <input type="checkbox" name="allowOverCredit" value="1" required />
                Allow going over the credit limit
              </label>
            ) : null}
            {!overLimit || user.role === "ADMIN" ? (
              <SubmitButton size="sm" pendingLabel="Invoicing…" className="font-bold">{canAcceptAndInvoice ? "Accept and invoice" : "Convert to invoice"}</SubmitButton>
            ) : null}
          </form>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className={`${cardClass} px-4 py-3`}>
              <QuotationStages status={quotation.status} converted={converted} />
            </div>

            {canRenew ? (
              <form action={renewAction} className={`${cardClass} flex flex-wrap items-end gap-3 px-4 py-3`}>
                <div>
                  <label htmlFor="quote-renew-until" className={fieldLabel}>New good-until date</label>
                  <input name="validUntil" type="date" required min={eatDateKey(new Date(), zone)} defaultValue={renewDefault} id="quote-renew-until" className="h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm" />
                </div>
                <SubmitButton size="sm" pendingLabel="Renewing…" className="font-bold" name="mode" value="renew">Renew as is</SubmitButton>
                <SubmitButton variant="secondary" size="sm" pendingLabel="Reopening…" name="mode" value="edit">Reopen to edit</SubmitButton>
              </form>
            ) : null}

            <div className={cardClass}>
              <div className={cardHeadClass}>Items</div>
              {editingLines ? (
                <>
                  <div className="divide-y divide-[var(--line)]">
                    {quotation.items.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-end gap-2 p-3">
                        {/* These inputs belong to the "Save changes" form below,
                            joined to it by id rather than by nesting — a form
                            cannot contain the Remove form beside them. */}
                        <div className="flex flex-1 flex-wrap items-end gap-2">
                          <label className={`min-w-[180px] flex-1 ${editLabel}`}>Item
                            <PartPickerField
                              parts={toClientSafe(parts)}
                              formId={EDIT_FORM_ID}
                              name={`desc__${item.id}`}
                              partIdName={`part__${item.id}`}
                              priceFieldName={`price__${item.id}`}
                              defaultValue={item.description}
                              defaultPartId={item.partId ?? ""}
                            />
                          </label>
                          <label className={`w-20 ${editLabel}`}>How many
                            <input form={EDIT_FORM_ID} name={`qty__${item.id}`} type="number" min="1" step="any" defaultValue={item.quantity} className={editInput} />
                          </label>
                          <label className={`w-32 ${editLabel}`}>Price each
                            <input form={EDIT_FORM_ID} name={`price__${item.id}`} type="number" min="0" step="any" defaultValue={item.unitPrice} className={editInput} />
                          </label>
                          {can.overrideDiscount(user) ? (
                            <label className={`w-20 ${editLabel}`}>Discount %
                              <input form={EDIT_FORM_ID} name={`disc__${item.id}`} type="number" min="0" max="100" step="any" defaultValue={item.discount} className={editInput} />
                            </label>
                          ) : null}
                        </div>
                        <form
                          action={async (fd: FormData) => {
                            "use server";
                            const { user: actor, orgId: actorOrg } = await requireOrgSession();
                            await assertModule(actorOrg, ["INVOICING", "SALES"]);
                            if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) return;
                            await removeQuotationItem(String(fd.get("itemId") ?? ""));
                            revalidatePath(`/documents/quotations/${id}`);
                            redirect(flash(`/documents/quotations/${id}?edit=1`, "Line removed"));
                          }}
                        >
                          <input type="hidden" name="itemId" value={item.id} />
                          <SubmitButton bare className="h-9 rounded-md border border-red-500/30 px-3 text-[0.75rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400">Remove</SubmitButton>
                        </form>
                      </div>
                    ))}
                    <form
                      action={async (fd: FormData) => {
                        "use server";
                        const { user: actor, orgId: actorOrg } = await requireOrgSession();
                        await assertModule(actorOrg, ["INVOICING", "SALES"]);
                        if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) return;
                        await addQuotationItem(id, {
                          description: String(fd.get("description") ?? ""),
                          partId: String(fd.get("partId") ?? "") || null,
                          quantity: Number(fd.get("quantity")) || 1,
                          unitPrice: Number(fd.get("unitPrice")) || 0,
                          discount: Number(fd.get("discount")) || 0,
                        });
                        revalidatePath(`/documents/quotations/${id}`);
                        redirect(flash(`/documents/quotations/${id}?edit=1`, "Line added"));
                      }}
                      className="flex flex-wrap items-end gap-2 bg-[var(--panel-strong)]/40 p-3"
                    >
                      <label className={`min-w-[180px] flex-1 ${editLabel}`}>New item
                        <PartPickerField parts={toClientSafe(parts)} required placeholder="From stock, or type your own" />
                      </label>
                      <label className={`w-20 ${editLabel}`}>How many
                        <input name="quantity" type="number" min="1" step="any" defaultValue={1} className={editInput} />
                      </label>
                      <label className={`w-32 ${editLabel}`}>Price each
                        <input name="unitPrice" type="number" min="0" step="any" defaultValue={0} className={editInput} />
                      </label>
                      {can.overrideDiscount(user) ? (
                        <label className={`w-20 ${editLabel}`}>Discount %
                          <input name="discount" type="number" min="0" max="100" step="any" defaultValue={0} className={editInput} />
                        </label>
                      ) : null}
                      <SubmitButton variant="secondary" size="sm">Add</SubmitButton>
                    </form>
                  </div>
                </>
              ) : quotation.items.length ? (
                <DataTable
                  frameless
                  rows={quotation.items}
                  getRowKey={(l) => l.id}
                  dense
                  renderMobileCard={(row) => (
                    <div className="px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.description}</p>
                        <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(row.lineTotal, currency)}</p>
                      </div>
                      <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                        {row.quantity} at {formatMoney(row.unitPrice, currency)} each{row.discount > 0 ? `, ${row.discount}% off` : ""}
                      </p>
                    </div>
                  )}
                  columns={[
                    { key: "description", header: "Item", cell: (row) => <span className="font-medium">{row.description}</span> },
                    { key: "quantity", header: "How many", align: "right", className: "w-24 whitespace-nowrap tabular-nums", cell: (row) => row.quantity },
                    { key: "unitPrice", header: "Price each", align: "right", className: "whitespace-nowrap tabular-nums", cell: (row) => formatMoney(row.unitPrice, currency) },
                    ...(hasDiscount ? [{ key: "discount", header: "Discount", align: "right" as const, className: "w-24 whitespace-nowrap tabular-nums", cell: (row: (typeof quotation.items)[number]) => (row.discount > 0 ? `${row.discount}%` : "") }] : []),
                    { key: "total", header: "Total", align: "right", className: "whitespace-nowrap font-bold tabular-nums", cell: (row) => formatMoney(row.lineTotal, currency) },
                  ]}
                />
              ) : <div className="p-4 text-[0.8125rem] text-[var(--ink-muted)]">No items yet.</div>}
              <div className="flex flex-col items-end gap-1 border-t border-[var(--line)] px-4 py-3">
                {quotation.discountAmount > 0 || quotation.vatAmount > 0 ? (
                  <div className="flex w-full max-w-xs justify-between text-[0.8125rem]"><span className="text-[var(--ink-muted)]">Subtotal</span><span className="font-medium tabular-nums">{formatMoney(subtotal, currency)}</span></div>
                ) : null}
                {quotation.discountAmount > 0 ? <div className="flex w-full max-w-xs justify-between text-[0.8125rem]"><span className="text-[var(--ink-muted)]">Discount</span><span className="tabular-nums text-red-500">− {formatMoney(quotation.discountAmount, currency)}</span></div> : null}
                {taxLine ? <div className="flex w-full max-w-xs justify-between text-[0.8125rem]"><span className="text-[var(--ink-muted)]">{taxLine}</span><span className="font-medium tabular-nums">{formatMoney(quotation.vatAmount, currency)}</span></div> : null}
                <div className="flex w-full max-w-xs justify-between text-[0.875rem]"><span className="font-bold">Total</span><span className="font-black tabular-nums">{formatMoney(total, currency)}</span></div>
              </div>
            </div>

            {quotation.notes && !isEdit ? (
              <div className={cardClass}>
                <div className={cardHeadClass}>Notes</div>
                <div className="whitespace-pre-wrap p-4 text-[0.8125rem] text-[var(--ink-muted)]">{sanitizeText(quotation.notes)}</div>
              </div>
            ) : null}

            {isEdit ? (
              <form
                action={async (fd: FormData) => {
                  "use server";
                  const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
                  await assertModule(actorOrg, ["INVOICING", "SALES"]);
                  assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
                  if (!can.createQuotations(actor)) redirect("/dashboard");
                  if (!(await recordOnUserBranch(actor, actorOrg, "quotation", id))) redirect("/documents/quotations");
                  // Customer name printed on the quotation: admins only, this one
                  // field, and never a move to another client.
                  if (actor.role === "ADMIN" && fd.has("customerName")) {
                    const nextName = String(fd.get("customerName") ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null;
                    const before = await prisma.quotation.findFirst({ where: { id, orgId: actorOrg }, select: { customerName: true, quoteNumber: true, status: true } });
                    if (before && before.status !== "VOID" && (before.customerName ?? null) !== nextName) {
                      const fixed = await quotationCustomerFixed(actorOrg, before);
                      if (fixed) redirect(flashError(`/documents/quotations/${id}`, fixed));
                      await prisma.quotation.updateMany({ where: { id, orgId: actorOrg }, data: { customerName: nextName } });
                      await writeSystemAuditEvent({
                        orgId: actorOrg, actorUserId: actor.id, entityType: "Quotation", entityId: id,
                        action: "DOCUMENT_CUSTOMER_NAME_CHANGED",
                        summary: `${before.quoteNumber}: name on quotation ${before.customerName ? `"${before.customerName}"` : "(client's name)"} → ${nextName ? `"${nextName}"` : "(client's name)"}`,
                      });
                    }
                  }
                  // Dates and notes are on the form for a draft only;
                  // updateQuotationDetails refuses anything but an editable draft.
                  if (fd.has("issueDate")) {
                    try {
                      await updateQuotationDetails(id, {
                        issueDate: String(fd.get("issueDate") ?? "").trim(),
                        validUntil: String(fd.get("validUntil") ?? "").trim(),
                        notes: String(fd.get("notes") ?? ""),
                      });
                    } catch (e) {
                      redirect(flashError(`/documents/quotations/${id}?edit=1`, e instanceof Error ? e.message : "Could not save the quotation"));
                    }
                  }
                  // The line inputs post with this form, so the one Save button
                  // saves the lines too. Re-read the rows rather than closing
                  // over quotation.items: a server action serialises what it
                  // captures.
                  const rows = await prisma.quotationItem.findMany({
                    where: { quotationId: id, quotation: { orgId: actorOrg } },
                    select: { id: true, quantity: true, unitPrice: true, discount: true },
                  });
                  for (const item of rows) {
                    const price = Number(fd.get(`price__${item.id}`));
                    const qty = Number(fd.get(`qty__${item.id}`));
                    const discRaw = fd.get(`disc__${item.id}`);
                    const disc = discRaw === null ? item.discount : Number(discRaw);
                    const desc = fd.get(`desc__${item.id}`);
                    // A row missing from the payload is a row that was not
                    // rendered; leave it alone rather than overwrite it.
                    if (desc === null) continue;
                    await updateQuotationItem(item.id, {
                      description: String(desc),
                      partId: String(fd.get(`part__${item.id}`) ?? "") || null,
                      quantity: Number.isFinite(qty) && qty > 0 ? qty : item.quantity,
                      unitPrice: Number.isFinite(price) && price >= 0 ? price : item.unitPrice,
                      discount: Number.isFinite(disc) && disc >= 0 ? disc : item.discount,
                    });
                  }
                  revalidatePath(`/documents/quotations/${id}`);
                  revalidatePath("/documents/quotations");
                  redirect(flash(`/documents/quotations/${id}`, "Quotation saved"));
                }}
                id={EDIT_FORM_ID}
                className={cardClass}
              >
                <div className={cardHeadClass}>Edit quotation</div>
                {canRenameCustomer ? (
                  <div className="px-4 pt-4">
                    <label htmlFor="f-customerName" className={fieldLabel}>Customer name on quotation</label>
                    <input id="f-customerName"
                      name="customerName"
                      maxLength={120}
                      defaultValue={quotation.customerName ?? ""}
                      placeholder={clientDisplayName(quotation.client ?? null, "Client's name")}
                      className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50"
                    />
                    <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Empty prints the client&apos;s name.</p>
                  </div>
                ) : null}
                {canEdit ? (<>
                <div className="grid grid-cols-1 gap-3 p-4 min-[600px]:grid-cols-2">
                  <div>
                    <label htmlFor="f-issueDate" className={fieldLabel}>Date on it</label>
                    <input id="f-issueDate" name="issueDate" type="date" defaultValue={eatDateKey(new Date(quotation.issueDate ?? quotation.createdAt))} className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
                  </div>
                  <div>
                    <label htmlFor="f-validUntil" className={fieldLabel}>Good until</label>
                    <input id="f-validUntil" name="validUntil" type="date" defaultValue={quotation.validUntil ? eatDateKey(new Date(quotation.validUntil)) : ""} className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
                  </div>
                </div>
                <div className="px-4 pb-4">
                  <label htmlFor="f-notes" className={fieldLabel}>Notes</label>
                  <textarea id="f-notes" name="notes" defaultValue={quotation.notes ?? ""} rows={4} className="w-full resize-y rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50" />
                </div>
                </>) : null}
                <div className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-3">
                  <SubmitButton size="sm" className="font-bold">Save changes</SubmitButton>
                  <Button href={recordHref} variant="secondary" size="sm">Cancel</Button>
                </div>
              </form>
            ) : null}
          </div>

          <RecordSummaryRail
            headline={{ label: "Total", value: formatMoney(total, currency), tone: "ink" }}
            rows={rows}
            party={party}
            related={related}
            activity={activity}
          />
        </div>
      </section>
    </>
  );
}
