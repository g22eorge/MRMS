export const dynamic = "force-dynamic";

import { formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { linkRef } from "@/lib/routing/short-ref";
import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { recordOnUserBranch } from "../../branch-access";
import { getCurrentUserRole } from "@/lib/session";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDate, formatEATTime } from "@/lib/date-eat";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import Link from "next/link";
import { sanitizeText, sanitizeOptionalText } from "@/lib/sanitize";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { EditDialog } from "@/components/ui/EditDialog";
import { shareReceiptDocument } from "@/lib/notifications/share-document";
import { DocumentActionBar } from "@/components/documents/DocumentActionBar";
import { DocumentSummaryRail } from "@/components/documents/DocumentSummaryRail";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-3 text-[0.6875rem] font-bold text-[var(--ink-muted)]";
const clientSelect = { fullName: true, phone: true, email: true, organization: true, address: true } as const;

export default async function ReceiptDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { user } = await getCurrentUserRole();
  if (!canOpenPage("/documents/receipts", user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;

  const { id: ref } = await params;
  const id = await recordId("receipt", ref, orgId);
  const sp = searchParams ? await searchParams : {};
  const sent = typeof sp.sent === "string" ? sp.sent : undefined;

  // Reference + note are metadata only — amount, method and date never change
  // here, so the booked money stays exactly as posted.
  async function updateReceiptDetailsAction(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS"].includes(actor.role))) redirect("/dashboard");
    const reference = sanitizeOptionalText(String(formData.get("reference") ?? ""));
    const note = sanitizeOptionalText(String(formData.get("note") ?? ""));
    const target = await prisma.payment.findFirst({ where: { id, orgId: actorOrg, ...branchWhere(actor) }, select: { id: true } });
    if (!target) return;
    await prisma.payment.updateMany({
      where: { id, orgId: actorOrg, ...branchWhere(actor) },
      data: { reference: reference || null, note: note || null },
    });
    await writeSystemAuditEvent({
      orgId: actorOrg,
      actorUserId: actor.id,
      entityType: "Payment",
      entityId: id,
      action: "RECEIPT_DETAILS_UPDATED",
      summary: "Receipt reference/note updated",
    }).catch(() => {});
    revalidatePath(`/documents/receipts/${id}`);
    redirect(`/documents/receipts/${id}`);
  }

  // `[id]` is a Payment id — the receipt PDF and share actions are keyed by payment.
  const payment = await prisma.payment.findFirst({
    // Sales staff open only the receipts they recorded.
    where: { id, orgId, ...branchWhere(user), ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) },
    select: {
      id: true,
      amount: true,
      currency: true,
      method: true,
      reference: true,
      note: true,
      receivedAt: true,
      createdBy: { select: { name: true } },
      invoice: { select: { id: true, invoiceNumber: true, client: { select: clientSelect }, job: { select: { id: true, jobNumber: true, client: { select: clientSelect } } } } },
      sale: { select: { id: true, saleNumber: true, client: { select: clientSelect } } },
      receipts: { select: { receiptNumber: true, issuedAt: true, voidedAt: true, voidReason: true }, orderBy: { issuedAt: "desc" }, take: 1 },
    },
  });
  if (!payment) redirect("/documents/receipts");

  const org = await prisma.organization.findFirst({ where: { id: orgId }, select: { baseCurrency: true } });
  // The amount is in the payment's own currency; base is only the fallback.
  const currency = normalizeCurrency(payment.currency, normalizeCurrency(org?.baseCurrency, "UGX"));
  const receipt = payment.receipts[0] ?? null;
  const client = payment.invoice?.job?.client ?? payment.invoice?.client ?? payment.sale?.client ?? null;
  const isVoid = !!receipt?.voidedAt;
  const canSend = canOpenPage("/documents/receipts", user);
  const canEdit = (can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role)) && !isVoid;
  const isEdit = sp.edit === "1" && canEdit;
  const methodLabel = formatPaymentMethodLabel(payment.method);

  const source = payment.invoice
    ? { label: payment.invoice.invoiceNumber, href: `/documents/invoices/${linkRef(payment.invoice.invoiceNumber, payment.invoice.id)}`, kind: "Invoice" }
    : payment.sale
      ? { label: payment.sale.saleNumber, href: `/pos/${linkRef(payment.sale.saleNumber, payment.sale.id)}`, kind: "Sale" }
      : null;

  async function sendReceiptWhatsAppAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/receipts", actor)) return;
    if (ownDocumentsOnly(actor) && !(await prisma.payment.findFirst({ where: { id, orgId: actorOrg, createdById: actor.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "payment", id))) return;
    const ok = await shareReceiptDocument({ orgId: actorOrg, paymentId: id, channel: "whatsapp" });
    redirect(`/documents/receipts/${id}?sent=${ok ? "whatsapp" : "failed"}`);
  }
  async function sendReceiptEmailAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/receipts", actor)) return;
    if (ownDocumentsOnly(actor) && !(await prisma.payment.findFirst({ where: { id, orgId: actorOrg, createdById: actor.id }, select: { id: true } }))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "payment", id))) return;
    const ok = await shareReceiptDocument({ orgId: actorOrg, paymentId: id, channel: "email" });
    redirect(`/documents/receipts/${id}?sent=${ok ? "email" : "failed"}`);
  }

  const status: { label: string; tone: BadgeTone } = isVoid
    ? { label: "Void", tone: "danger" }
    : { label: methodLabel, tone: "accent" };

  const secondary = (
    <>
      {canSend && client?.phone && (
        <form action={sendReceiptWhatsAppAction} className="inline">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">WhatsApp</SubmitButton>
        </form>
      )}
      {canSend && client?.email && (
        <form action={sendReceiptEmailAction} className="inline">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Email</SubmitButton>
        </form>
      )}
      <Link prefetch={false} href={`/api/payments/${payment.id}/receipt`} className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-bold">PDF</Link>
      {canEdit && !isEdit ? (
        <Link href={`/documents/receipts/${payment.id}?edit=1`} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Edit</Link>
      ) : null}
    </>
  );

  const rows = [
    ...(receipt ? [{ label: "Receipt #", value: <span className="mono">{receipt.receiptNumber}</span> }] : []),
    { label: "Received", value: formatEATDate(payment.receivedAt) },
    { label: "Method", value: methodLabel },
    ...(payment.reference ? [{ label: "Reference", value: payment.reference }] : []),
    ...(payment.createdBy?.name ? [{ label: "Recorded by", value: payment.createdBy.name }] : []),
  ];

  const related = [
    ...(source ? [{ label: source.label, href: source.href, sub: source.kind }] : []),
    ...(payment.invoice?.job ? [{ label: payment.invoice.job.jobNumber, href: `/jobs/${linkRef(payment.invoice.job.jobNumber, payment.invoice.job.id)}`, sub: "Job" }] : []),
  ];

  return (
    <section className="space-y-4 pb-20">
      <RecordAddress kind="receipt" id={id} orgId={orgId} />
      <DocumentActionBar
        backHref="/documents/receipts"
        title={receipt ? `Receipt ${receipt.receiptNumber}` : "Payment receipt"}
        status={status}
        secondary={secondary}
      />

      {sent && (
        <div className={`rounded-xl border px-4 py-3 text-[0.8125rem] font-medium ${sent === "failed" ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"}`}>
          {sent === "whatsapp" && "WhatsApp message queued — track delivery in the outbox."}
          {sent === "email" && "Email queued — track delivery in the outbox."}
          {sent === "failed" && "Could not send: no client phone or email on file for this receipt."}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className={cardClass}>
            <div className={cardHeadClass}>Payment</div>
            <div className="grid grid-cols-1 gap-4 p-4 min-[600px]:grid-cols-2">
              <div>
                <p className="mb-1 text-[0.6875rem] font-bold text-[var(--ink-muted)]">Amount</p>
                <p className="mono text-[1.25rem] font-black tabular-nums">{formatMoney(payment.amount, currency)}</p>
              </div>
              <div>
                <p className="mb-1 text-[0.6875rem] font-bold text-[var(--ink-muted)]">Method</p>
                <p className="text-[0.8125rem] font-medium">{methodLabel}</p>
              </div>
              <div>
                <p className="mb-1 text-[0.6875rem] font-bold text-[var(--ink-muted)]">Received</p>
                <p className="text-[0.8125rem] font-medium">{formatEATDate(payment.receivedAt)} · {formatEATTime(payment.receivedAt)}</p>
              </div>
              <div>
                <p className="mb-1 text-[0.6875rem] font-bold text-[var(--ink-muted)]">Reference</p>
                <p className="text-[0.8125rem] font-medium">{payment.reference || "—"}</p>
              </div>
              {payment.note && (
                <div className="min-[600px]:col-span-2">
                  <p className="mb-1 text-[0.6875rem] font-bold text-[var(--ink-muted)]">Note</p>
                  <p className="whitespace-pre-wrap text-[0.8125rem] text-[var(--ink-muted)]">{sanitizeText(payment.note)}</p>
                </div>
              )}
            </div>
          </div>

          {source && (
            <div className={cardClass}>
              <div className={cardHeadClass}>Receipt for</div>
              <div className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">{source.kind}</p>
                  <p className="mono text-[0.875rem] font-semibold">{source.label}</p>
                </div>
                <Link href={source.href} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Open {source.kind.toLowerCase()}</Link>
              </div>
            </div>
          )}

          {isVoid && receipt?.voidReason && (
            <div className={cardClass}>
              <div className={cardHeadClass}>Void reason</div>
              <div className="p-4 text-[0.8125rem] text-[var(--ink-muted)]">{sanitizeText(receipt.voidReason)}</div>
            </div>
          )}
        </div>

        <DocumentSummaryRail
          headline={{ label: "Amount", value: formatMoney(payment.amount, currency), tone: isVoid ? "crit" : "good" }}
          rows={rows}
          client={client}
          related={related}
          activity={[{ label: "Payment received", at: formatEATDate(payment.receivedAt) }, ...(isVoid && receipt?.voidedAt ? [{ label: "Voided", at: formatEATDate(receipt.voidedAt) }] : [])]}
        />
      </div>

      {isEdit ? (
        <EditDialog title={`Edit receipt · ${receipt?.receiptNumber ?? payment.id.slice(-6)}`} closeHref={`/documents/receipts/${payment.id}`}>
          <form action={updateReceiptDetailsAction} className="space-y-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Reference and note only. Amount, method and date can&apos;t change.</p>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Reference
              <input aria-label="Reference"
                name="reference"
                defaultValue={payment.reference ?? ""}
                placeholder="Optional"
                className="mt-1 h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50"
              />
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Note
              <textarea
                name="note"
                rows={3}
                defaultValue={payment.note ?? ""}
                placeholder="Optional"
                className="mt-1 w-full resize-none rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]/50"
              />
            </label>
            <SubmitButton bare className="btn-premium h-10 w-full rounded-lg px-3 text-sm font-bold">Save changes</SubmitButton>
          </form>
        </EditDialog>
      ) : null}
    </section>
  );
}
