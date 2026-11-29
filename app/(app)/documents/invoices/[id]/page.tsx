import { flash, flashError } from "@/lib/flash";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { clientDisplayName } from "@/lib/client-name";
import { prisma, toClientSafe } from "@/lib/prisma";
import type { InvoiceType } from "@prisma/client";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { documentOwed } from "@/lib/commercial/amount-owed";
import { getCurrentUserRole } from "@/lib/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { formatMoney, normalizeCurrency, roundMoney } from "@/lib/currency";
import { computeVat } from "@/lib/commercial/vat";
import { formatEATDate, eatDateKey } from "@/lib/date-eat";
import { DataTable } from "@/components/ui/DataTable";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import Link from "next/link";
import { sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { shareInvoiceDocument } from "@/lib/notifications/share-document";
import { DocumentActionBar } from "@/components/documents/DocumentActionBar";
import { DocumentSummaryRail } from "@/components/documents/DocumentSummaryRail";
import { CollectPaymentButton } from "@/components/documents/CollectPaymentButton";
import { InvoiceMoreMenu } from "@/components/documents/InvoiceMoreMenu";
import { InvoiceCreateDialog } from "../InvoiceCreateDialog";

import { createDeliveryNoteFromInvoice } from "@/lib/commercial/delivery-note-from-invoice";
import { SubmitButton } from "@/components/ui/SubmitButton";
const INVOICE_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  ISSUED: "sky",
  PAID: "success",
  VOID: "danger",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  ISSUED: "Unpaid",
  PAID: "Paid",
  VOID: "Void",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-3 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-[var(--ink-muted)]";

/* Edit handled via ?edit=1 query param */
export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { user } = await getCurrentUserRole();
  if (
    !(
      can.viewFinancials(user) ||
      ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)
    )
  ) {
    redirect("/dashboard");
  }
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;

  const { id } = await params;
  // Every query below is explicitly scoped by orgId, so the fully-typed prisma
  // client (which preserves select inference) is used directly.
  const db = prisma;

  const invoice = await db.invoice.findFirst({
    where: { id, orgId: orgId },
    select: {
      id: true,
      invoiceNumber: true,
      invoiceType: true,
      status: true,
      currency: true,
      exchangeRateToBase: true,
      totalAmount: true,
      paidAmount: true,
      issuedAt: true,
      dueDate: true,
      subject: true,
      notes: true,
      customerName: true,
      client: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          organization: true,
          address: true,
        },
      },
      job: {
        select: {
          id: true,
          jobNumber: true,
          brand: true,
          model: true,
          status: true,
        },
      },
      lines: {
        select: {
          id: true,
          description: true,
          quantity: true,
          unitPrice: true,
          discountAmount: true,
          taxAmount: true,
          lineTotal: true,
          sourceType: true,
          sourceId: true,
        },
        orderBy: { createdAt: "asc" },
      },
      // Every payment mints a receipt through createReceiptForPayment, but this
      // page never read them back, so the document it caused was invisible from
      // the document that caused it.
      receipts: { select: { id: true, receiptNumber: true, paymentId: true } },
      // An invoice-sourced credit note reduces the invoice, and its refund pays
      // out against it, but neither was readable from the invoice itself — the
      // POS sale page shows both and this one showed nothing.
      creditNotes: {
        select: { id: true, creditNoteNumber: true, totalAmount: true, currency: true, exchangeRateToBase: true, issuedAt: true, reason: true },
        orderBy: { issuedAt: "desc" },
      },
      refunds: {
        select: { id: true, amount: true, method: true, refundedAt: true, creditNoteId: true },
        orderBy: { refundedAt: "desc" },
      },
      payments: {
        select: {
          id: true,
          amount: true,
          receivedAt: true,
          method: true,
          reference: true,
          createdBy: { select: { name: true } },
        },
        orderBy: { receivedAt: "desc" },
      },
      deliveryNotes: {
        select: {
          id: true,
          deliveryNoteNumber: true,
          deliveredAt: true,
          deliveryMethod: true,
          deliveredByName: true,
          receivedByName: true,
        },
      },
    },
  });

  if (!invoice) redirect("/documents/invoices");

  const org = await db.organization.findFirst({
    where: { id: orgId },
    select: { baseCurrency: true },
  });
  const currency = normalizeCurrency(
    org?.baseCurrency,
    normalizeCurrency(invoice.currency, "UGX")
  );
  const invoiceCurrency = normalizeCurrency(invoice.currency, "UGX");
  const baseCurrency = normalizeCurrency(org?.baseCurrency, "UGX");

  // When lines exist, they are the itemised truth shown on the PDF, so the total
  // comes from them (keeping the breakdown and the rail consistent). A totalled
  // invoice with no line rows falls back to the stored totalAmount. Lifecycle
  // respects the stored status so a zero/absent-line invoice never reads "Paid".
  const subtotal = invoice.lines.reduce((s, l) => s + l.lineTotal, 0);
  const taxTotal = invoice.lines.reduce((s, l) => s + (l.taxAmount ?? 0), 0);
  const total = invoice.lines.length ? subtotal + taxTotal : (invoice.totalAmount || 0);
  const paidAmount = invoice.paidAmount ?? 0;
  // total - credited - net paid (lib/commercial/amount-owed): a credit note
  // reduces what is owed, it is not a payment and paidAmount never sees it.
  const owed = documentOwed(
    { totalAmount: total, paidAmount, currency: invoice.currency, exchangeRateToBase: invoice.exchangeRateToBase, creditNotes: invoice.creditNotes },
    baseCurrency,
  );
  const credited = owed.credited;
  const balance = owed.doc.balance;
  const isVoid = invoice.status === "VOID";
  const isPaid = invoice.status === "PAID" || (total > 0 && balance <= 0);
  const isOverdue = !isPaid && !isVoid && !!invoice.dueDate && new Date(invoice.dueDate) < new Date();
  const canSend = can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);
  const canVoid = can.voidInvoices(user) || ["ADMIN", "OPS"].includes(user.role);

  // ---- Send actions (WhatsApp / email) — work for standalone AND job-linked
  // invoices, log to the outbox, and give the user feedback via ?sent=. ----
  async function sendInvoiceWhatsAppAction() {
    "use server";
    const { user: actor, orgId: actorOrg } = await requireOrgSession();
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    const ok = await shareInvoiceDocument({ orgId: actorOrg, invoiceId: id, channel: "whatsapp" });
    redirect(`/documents/invoices/${id}?sent=${ok ? "whatsapp" : "failed"}`);
  }
  async function sendInvoiceEmailAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    const ok = await shareInvoiceDocument({ orgId: actorOrg, invoiceId: id, channel: "email" });
    redirect(`/documents/invoices/${id}?sent=${ok ? "email" : "failed"}`);
  }

  // The chain quotation -> invoice -> delivery note had no third step in the
  // interface: this page listed delivery notes but offered no way to raise one,
  // so the only route was the Delivery Notes page and picking the invoice back
  // out of a dropdown. Payment is deliberately not checked — goods sold on
  // credit are delivered before they are paid for.
  async function createDeliveryNoteAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    const result = await createDeliveryNoteFromInvoice({
      orgId: actorOrg,
      invoiceId: id,
      actorUserId: actor.id,
      // Who carried and who signed is filled in on the note itself; the names
      // are not known at the moment the document is raised from the invoice.
      deliveredByName: actor.name ?? "",
      receivedByName: "",
    });
    if (!result.ok) redirect(`/documents/invoices/${id}?dn=failed`);
    redirect(`/documents/delivery-notes/${result.deliveryNoteId}`);
  }

  // ---- Edit dialog data (loaded only when ?edit=1) ----
  const sp = searchParams ? await searchParams : {};
  const isEdit = sp.edit === "1";
  const sent = typeof sp.sent === "string" ? sp.sent : undefined;
  const clients = isEdit ? await db.client.findMany({
    where: { orgId: orgId },
    select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true },
    orderBy: { fullName: "asc" },
  }) : [];
  const leads = isEdit ? await db.lead.findMany({
    where: { orgId: orgId },
    select: { id: true, fullName: true, phone: true, email: true, organization: true, interest: true },
    orderBy: { fullName: "asc" },
  }) : [];
  const jobs = isEdit ? await db.job.findMany({
    where: { orgId: orgId },
    select: { id: true, jobNumber: true, brand: true, model: true, client: { select: { fullName: true, phone: true, address: true, organization: true } } },
    orderBy: { receivedAt: "desc" },
  }) : [];
  const parts = isEdit ? await db.part.findMany({
    where: { orgId: orgId },
    select: { id: true, sku: true, name: true, unitCost: true, qtyOnHand: true },
    orderBy: { name: "asc" },
  }) : [];
  const taxRates = isEdit ? await db.taxRate.findMany({
    where: { orgId: orgId },
    select: { id: true, name: true, code: true, rate: true, isDefault: true },
  }) : [];
  const editInitialData = isEdit ? {
    clientId: invoice.client?.id ?? "",
    customerName: invoice.customerName ?? "",
    invoiceType: invoice.invoiceType ?? "SERVICE",
    subject: invoice.subject ?? "",
    issueDate: invoice.issuedAt ? eatDateKey(new Date(invoice.issuedAt)) : "",
    dueDate: invoice.dueDate ? eatDateKey(new Date(invoice.dueDate)) : "",
    notes: invoice.notes ?? "",
    // Invoice has no taxRate/taxLabel columns — tax lives per line. Derive it.
    taxEnabled: taxTotal > 0,
    taxRate: subtotal > 0 ? Number(((taxTotal / subtotal) * 100).toFixed(2)) : 0,
    taxLabel: "VAT",
    // Lines come back as they were saved: with their product (so a re-save
    // does not hand the stock back) and with the discount as the percentage
    // the form edits (it was given the amount, and read it as a percent).
    lines: invoice.lines.map((l) => {
      const gross = l.quantity * l.unitPrice;
      return {
        partId: l.sourceType === "Part" ? l.sourceId : null,
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: gross > 0 && l.discountAmount > 0 ? Number(((l.discountAmount / gross) * 100).toFixed(8)) : 0,
      };
    }),
  } : undefined;
  const canOverrideDiscountEdit = isEdit ? can.overrideDiscount(user) : false;
  // ---- End edit dialog data ----

  const status: { label: string; tone: BadgeTone } =
    isVoid ? { label: "Void", tone: "danger" }
      : isPaid ? { label: "Paid", tone: "success" }
        : paidAmount > 0 ? { label: "Partially paid", tone: "warning" }
          : isOverdue ? { label: "Overdue", tone: "danger" }
            : { label: STATUS_LABEL[invoice.status] ?? invoice.status, tone: INVOICE_STATUS_TONES[invoice.status] ?? "sky" };

  const primary = !isPaid && !isVoid ? (
    <CollectPaymentButton
      invoiceId={invoice.id}
      currency={invoiceCurrency}
      baseCurrency={baseCurrency}
      balance={balance}
      autoOpen={sp.pay === "1"}
    />
  ) : null;

  const secondary = (
    <>
      {canSend && invoice.client?.phone && (
        <form action={sendInvoiceWhatsAppAction} className="inline">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">WhatsApp</SubmitButton>
        </form>
      )}
      {canSend && invoice.client?.email && (
        <form action={sendInvoiceEmailAction} className="inline">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Email</SubmitButton>
        </form>
      )}
      <Link href={`/api/invoices/${invoice.id}/pdf`} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">PDF</Link>
      <Link href={`/documents/invoices/${invoice.id}?edit=1`} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Edit</Link>
      {!isVoid && canSend && (
        invoice.deliveryNotes.length > 0 ? (
          <Link
            href={`/documents/delivery-notes/${invoice.deliveryNotes[0].id}`}
            className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium"
          >
            Delivery note
          </Link>
        ) : (
          <form action={createDeliveryNoteAction} className="inline">
            <SubmitButton bare pendingLabel="Creating…" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">
              Create delivery note
            </SubmitButton>
          </form>
        )
      )}
      {/* The invoice listed its credit notes but could not start one; that
          meant going to Credit Notes and finding this invoice again. Same
          roles as the Credit Notes screen. */}
      {!isVoid && invoice.status !== "DRAFT" && ["ADMIN", "OPS", "MANAGER"].includes(user.role) && (
        <Link
          href={`/documents/credit-notes?source=invoice:${invoice.id}`}
          className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium"
        >
          Issue credit note
        </Link>
      )}
    </>
  );

  const related = [
    ...(invoice.job ? [{ label: invoice.job.jobNumber, href: `/jobs/${invoice.job.id}`, sub: `${invoice.job.brand} ${invoice.job.model}`.trim() || "Job" }] : []),
    // These carried no href, so the numbers rendered as plain text and the
    // chain dead-ended on the page that lists it.
    ...invoice.deliveryNotes.map((dn) => ({
      label: dn.deliveryNoteNumber,
      href: `/documents/delivery-notes/${dn.id}`,
      sub: `Delivered ${formatEATDate(dn.deliveredAt)}`,
    })),
    ...invoice.receipts.map((r) => ({
      label: r.receiptNumber,
      href: `/documents/receipts/${r.id}`,
      sub: "Receipt",
    })),
    ...invoice.creditNotes.map((cn) => ({
      label: cn.creditNoteNumber,
      href: `/documents/credit-notes/${cn.id}`,
      sub: `Credit note ${formatMoney(cn.totalAmount, currency)}`,
    })),
    ...invoice.refunds.map((r) => ({
      label: formatMoney(r.amount, currency),
      href: `/documents/refunds/${r.id}`,
      sub: `Refund ${formatEATDate(r.refundedAt)}`,
    })),
  ];

  const activity = [
    { label: "Issued", at: formatEATDate(invoice.issuedAt) },
    ...[...invoice.payments].reverse().map((p) => ({ label: `Payment ${formatMoney(p.amount, currency)}`, at: formatEATDate(p.receivedAt) })),
    ...(isVoid ? [{ label: "Voided", at: "—" }] : []),
  ];

  const rows = [
    { label: "Issued", value: formatEATDate(invoice.issuedAt) },
    { label: "Due", value: invoice.dueDate ? formatEATDate(invoice.dueDate) : "—" },
    { label: "Type", value: invoice.invoiceType ?? "—" },
    { label: "Total", value: formatMoney(total, currency) },
    ...(credited > 0 ? [{ label: "Credited", value: `−${formatMoney(credited, currency)}` }] : []),
    ...(paidAmount > 0 ? [{ label: "Paid", value: formatMoney(paidAmount, currency) }] : []),
    ...(owed.doc.inFavour > 0 ? [{ label: "Credit remaining", value: formatMoney(owed.doc.inFavour, currency) }] : []),
  ];

  const headline: { label: string; value: string; tone: "ink" | "good" | "warn" | "crit" } = isPaid
    ? credited > 0
      ? { label: "Settled", value: formatMoney(Math.max(0, balance), currency), tone: "good" }
      : { label: "Paid in full", value: formatMoney(total, currency), tone: "good" }
    : { label: "Balance due", value: formatMoney(balance, currency), tone: isOverdue ? "crit" : "warn" };

  return (
    <>
      <section className="space-y-4 pb-20">
        <DocumentActionBar
          backHref="/documents/invoices"
          eyebrow="Documents · Invoices"
          title={`Invoice ${invoice.invoiceNumber}`}
          status={status}
          primary={primary}
          secondary={secondary}
          overflow={<InvoiceMoreMenu invoiceId={invoice.id} canVoid={canVoid} isVoid={isVoid} />}
        />

        {sent && (
          <div
            className={`rounded-xl border px-4 py-3 text-[0.8125rem] font-medium ${
              sent === "failed"
                ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
            }`}
          >
            {sent === "whatsapp" && "WhatsApp message queued — track delivery in the job Messages tab / outbox."}
            {sent === "email" && "Email queued — track delivery in the outbox."}
            {sent === "failed" && "Could not send: this invoice has no client phone or email on file."}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Main column */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className={cardClass}>
              <div className={cardHeadClass}>Line Items</div>
              {invoice.lines.length ? (
                <>
                  <DataTable
                    frameless
                    rows={invoice.lines}
                    getRowKey={(l) => l.id}
                    dense
                    columns={[
                      {
                        key: "description",
                        header: "Description",
                        cell: (row) => <span className="font-medium">{row.description}</span>,
                      },
                      {
                        key: "quantity",
                        header: "Qty",
                        align: "center",
                        className: "w-[60px] whitespace-nowrap tabular-nums",
                        cell: (row) => <span>{row.quantity}</span>,
                      },
                      {
                        key: "unitPrice",
                        header: "Unit Price",
                        align: "right",
                        className: "min-w-[110px] whitespace-nowrap",
                        cell: (row) => <span className="mono tabular-nums">{formatMoney(row.unitPrice, currency)}</span>,
                      },
                      {
                        key: "tax",
                        header: "Tax",
                        align: "right",
                        className: "min-w-[100px] whitespace-nowrap",
                        cell: (row) => (
                          <span className="mono tabular-nums">
                            {row.taxAmount ? formatMoney(row.taxAmount, currency) : "—"}
                          </span>
                        ),
                      },
                      {
                        key: "total",
                        header: "Total",
                        align: "right",
                        className: "min-w-[100px] whitespace-nowrap",
                        cell: (row) => <span className="mono font-bold tabular-nums">{formatMoney(row.lineTotal, currency)}</span>,
                      },
                    ]}
                  />
                  <div className="flex flex-col items-end gap-1 border-t border-[var(--line)] px-4 py-3">
                    <div className="flex w-full max-w-xs justify-between text-[0.8125rem]">
                      <span className="text-[var(--ink-muted)]">Subtotal</span>
                      <span className="mono font-medium">{formatMoney(subtotal, currency)}</span>
                    </div>
                    <div className="flex w-full max-w-xs justify-between text-[0.8125rem]">
                      <span className="text-[var(--ink-muted)]">Tax</span>
                      <span className="mono font-medium">{formatMoney(taxTotal, currency)}</span>
                    </div>
                    <div className="flex w-full max-w-xs justify-between border-t border-[var(--line)] pt-1 text-[0.875rem]">
                      <span className="font-bold">Total</span>
                      <span className="mono font-black">{formatMoney(subtotal + taxTotal, currency)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-4 text-[0.8125rem] text-[var(--ink-muted)]">No items.</div>
              )}
            </div>

            {invoice.notes && (
              <div className={cardClass}>
                <div className={cardHeadClass}>Notes</div>
                <div className="whitespace-pre-wrap p-4 text-[0.8125rem] text-[var(--ink-muted)]">{sanitizeText(invoice.notes)}</div>
              </div>
            )}

            {invoice.payments.length > 0 && (
              <div className={cardClass}>
                <div className={cardHeadClass}>Payment History</div>
                <DataTable
                  frameless
                  rows={invoice.payments}
                  getRowKey={(p) => p.id}
                  empty="No payments."
                  columns={[
                    { key: "date", header: "Date", cell: (row) => formatEATDate(row.receivedAt) },
                    { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap tabular-nums", cell: (row) => formatMoney(row.amount, currency) },
                    { key: "method", header: "Method", cell: (row) => row.method },
                    { key: "reference", header: "Reference", cell: (row) => row.reference ?? "—" },
                    { key: "by", header: "Recorded by", cell: (row) => row.createdBy?.name ?? "—" },
                    {
                      key: "receipt",
                      header: "Receipt",
                      cell: (row) => {
                        const receipt = invoice.receipts.find((r) => r.paymentId === row.id);
                        return receipt ? (
                          <Link href={`/documents/receipts/${receipt.id}`} className="mono text-[var(--accent)] hover:underline">
                            {receipt.receiptNumber}
                          </Link>
                        ) : (
                          <span className="text-[var(--ink-muted)]">—</span>
                        );
                      },
                    },
                  ]}
                />
              </div>
            )}

            {(invoice.creditNotes.length > 0 || invoice.refunds.length > 0) && (
              <div className={cardClass}>
                <div className={cardHeadClass}>Credit Notes &amp; Refunds</div>
                {invoice.creditNotes.length > 0 && (
                  <DataTable
                    frameless
                    rows={invoice.creditNotes}
                    getRowKey={(cn) => cn.id}
                    empty="No credit notes."
                    columns={[
                      {
                        key: "number",
                        header: "CN #",
                        cell: (row) => (
                          <Link href={`/documents/credit-notes/${row.id}`} className="mono text-[var(--accent)] hover:underline">
                            {row.creditNoteNumber}
                          </Link>
                        ),
                      },
                      { key: "issued", header: "Issued", cell: (row) => formatEATDate(row.issuedAt) },
                      { key: "reason", header: "Reason", cell: (row) => row.reason ?? "—" },
                      {
                        key: "amount",
                        header: "Amount",
                        align: "right",
                        className: "whitespace-nowrap tabular-nums",
                        cell: (row) => formatMoney(row.totalAmount, currency),
                      },
                    ]}
                  />
                )}
                {invoice.refunds.length > 0 && (
                  <DataTable
                    frameless
                    rows={invoice.refunds}
                    getRowKey={(r) => r.id}
                    empty="No refunds."
                    columns={[
                      {
                        key: "refund",
                        header: "Refund",
                        cell: (row) => (
                          <Link href={`/documents/refunds/${row.id}`} className="text-[var(--accent)] hover:underline">
                            {formatEATDate(row.refundedAt)}
                          </Link>
                        ),
                      },
                      { key: "method", header: "Method", cell: (row) => row.method },
                      {
                        key: "against",
                        header: "Against",
                        cell: (row) => {
                          const cn = invoice.creditNotes.find((c) => c.id === row.creditNoteId);
                          return cn ? <span className="mono">{cn.creditNoteNumber}</span> : <span className="text-[var(--ink-muted)]">—</span>;
                        },
                      },
                      {
                        key: "amount",
                        header: "Amount",
                        align: "right",
                        className: "whitespace-nowrap tabular-nums",
                        cell: (row) => formatMoney(row.amount, currency),
                      },
                    ]}
                  />
                )}
              </div>
            )}

            {invoice.deliveryNotes.length > 0 && (
              <div className={cardClass}>
                <div className={cardHeadClass}>Delivery Notes</div>
                <DataTable
                  frameless
                  rows={invoice.deliveryNotes}
                  getRowKey={(dn) => dn.id}
                  empty="No delivery notes."
                  columns={[
                    {
                      key: "number",
                      header: "DN #",
                      cell: (row) => (
                        <Link href={`/documents/delivery-notes/${row.id}`} className="mono text-[var(--accent)] hover:underline">
                          {row.deliveryNoteNumber}
                        </Link>
                      ),
                    },
                    { key: "date", header: "Delivered", cell: (row) => formatEATDate(row.deliveredAt) },
                    { key: "method", header: "Method", cell: (row) => row.deliveryMethod },
                    { key: "by", header: "Delivered by", cell: (row) => row.deliveredByName },
                    { key: "receivedBy", header: "Received by", cell: (row) => row.receivedByName },
                  ]}
                />
              </div>
            )}
          </div>

          {/* Summary rail */}
          <DocumentSummaryRail
            headline={headline}
            rows={rows}
            client={invoice.client}
            related={related}
            activity={activity}
          />
        </div>
      </section>

      {isEdit && (
        <InvoiceCreateDialog
          currency={currency}
          canOverrideDiscount={canOverrideDiscountEdit}
          clients={toClientSafe(clients)}
          leads={toClientSafe(leads)}
          jobs={toClientSafe(jobs)}
          parts={toClientSafe(parts)}
          taxRates={toClientSafe(taxRates)}
          defaultTaxApplicable={taxTotal > 0}
          defaultTaxRate={subtotal > 0 ? Number(((taxTotal / subtotal) * 100).toFixed(2)) : 0}
          defaultTaxLabel="VAT"
          action={async (fd: FormData) => {
            "use server";
            const fdId = String(fd.get("invoiceId") ?? "").trim();
            if (!fdId) return;

            // Tenant + status guard. A void invoice is never edited; a paid one
            // may still change its header (name, subject, notes, dates), but
            // not its lines (see below). This used to return silently.
            const target = await prisma.invoice.findFirst({
              where: { id: fdId, orgId: orgId },
              select: { id: true, status: true, currency: true, totalAmount: true, clientId: true, invoiceNumber: true, customerName: true },
            });
            if (!target) redirect(flashError("/documents/invoices", "Invoice not found."));
            if (target.status === "VOID") redirect(flashError(`/documents/invoices/${fdId}`, "A void invoice cannot be edited."));

            // Customer name printed on the invoice: admins only, and only this
            // field; it never moves the invoice to another client.
            const nameField = user.role === "ADMIN" && fd.has("customerName")
              ? (String(fd.get("customerName") ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null)
              : undefined;

            const taxApplicable = String(fd.get("taxApplicable") ?? "") === "1";
            const requestedTaxRate = Number(String(fd.get("taxRate") ?? "0").trim());
            const taxRate = taxApplicable ? Math.min(Math.max(Number.isFinite(requestedTaxRate) ? requestedTaxRate : 0, 0), 100) : 0;
            const canDisc = can.overrideDiscount(user);

            let rawItems: Array<{ partId?: string | null; description?: string; quantity?: number; unitPrice?: number; discount?: number }> = [];
            try { const p = JSON.parse(String(fd.get("items") ?? "[]")); if (Array.isArray(p)) rawItems = p; } catch {}
            const items = rawItems
              .map((item) => {
                const description = sanitizeText(String(item.description ?? ""));
                const quantity = Number(item.quantity);
                const unitPrice = Number(item.unitPrice);
                const gross = (Number.isFinite(quantity) ? quantity : 0) * (Number.isFinite(unitPrice) ? unitPrice : 0);
                const discountPercent = canDisc ? Math.min(Math.max(Number(item.discount) || 0, 0), 100) : 0;
                const discountAmount = gross * (discountPercent / 100);
                return { partId: item.partId || null, description, quantity, unitPrice, discountAmount, lineTotal: gross - discountAmount };
              })
              .filter((i) => i.description && Number.isFinite(i.quantity) && i.quantity > 0 && Number.isFinite(i.unitPrice) && i.unitPrice >= 0);
            if (!items.length) return;

            // Per-product tax, same as the create path. This used to apply the
            // single chosen rate to the whole subtotal and then pro-rate it back
            // across lines, which meant re-saving an invoice with no changes
            // taxed lines whose product is marked exempt. Totals were also left
            // unrounded, so a UGX invoice could sit at 14567.1 and the
            // paidAmount >= totalAmount test could never be satisfied by a
            // whole-shilling payment — the invoice was stuck at ISSUED forever.
            const editPartIds = [...new Set(items.map((i) => i.partId).filter((id): id is string => Boolean(id)))];
            const editTaxParts = editPartIds.length
              ? await prisma.part.findMany({
                  where: { id: { in: editPartIds }, orgId },
                  select: { id: true, taxable: true, taxRate: true, saleUomFactor: true, name: true, qtyOnHand: true },
                })
              : [];
            const editTaxByPart = new Map(editTaxParts.map((p) => [p.id, p]));
            const lineTaxes = items.map((item) => {
              const part = item.partId ? editTaxByPart.get(item.partId) : undefined;
              const taxable = part ? part.taxable : true;
              const rate = taxable ? (part?.taxRate ?? taxRate) : 0;
              return computeVat(item.lineTotal, { applicable: taxRate > 0, ratePercent: rate, inclusive: false }).vatAmount;
            });
            const newSubtotal = roundMoney(items.reduce((s, i) => s + i.lineTotal, 0), currency);
            const newTax = roundMoney(lineTaxes.reduce((sum, tax) => sum + tax, 0), currency);
            const totalAmount = roundMoney(newSubtotal + newTax, currency);
            // Lines and total unchanged: save the header only. The lines, the
            // stock and the payments are left exactly as they are, so changing
            // the name (or subject, notes, dates) never rebuilds the invoice.
            const savedLines = await prisma.invoiceLine.findMany({
              where: { invoiceId: fdId, orgId },
              select: { description: true, quantity: true, unitPrice: true, discountAmount: true, sourceType: true, sourceId: true },
              orderBy: { createdAt: "asc" },
            });
            const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
            // The form drops blank rows before saving, so a saved blank line
            // (no description) is compared the same way rather than read as a
            // change. On the header-only path it stays exactly as saved.
            const comparableLines = savedLines.filter((line) => line.description && line.quantity > 0);
            const linesUnchanged =
              comparableLines.length === items.length &&
              comparableLines.every((line, i) => {
                const item = items[i];
                return (
                  line.description === item.description &&
                  near(line.quantity, item.quantity) &&
                  near(line.unitPrice, item.unitPrice) &&
                  near(line.discountAmount ?? 0, item.discountAmount) &&
                  (line.sourceType === "Part" ? line.sourceId : null) === (item.partId ?? null)
                );
              }) &&
              near(target.totalAmount, totalAmount);
            const requestedHeaderClientId = String(fd.get("clientId") ?? "").trim() || null;
            const headerClientId = requestedHeaderClientId
              ? (await prisma.client.findFirst({ where: { id: requestedHeaderClientId, orgId }, select: { id: true } }))?.id ?? null
              : null;
            const clientChanged = Boolean(headerClientId) && headerClientId !== target.clientId;

            if (linesUnchanged) {
              if (target.status === "PAID" && clientChanged) {
                redirect(flashError(`/documents/invoices/${fdId}`, "A paid invoice cannot move to another client. Change the name on the invoice instead."));
              }
              await prisma.invoice.update({
                where: { id: fdId },
                data: {
                  subject: String(fd.get("subject") ?? "").trim() || null,
                  notes: String(fd.get("notes") ?? "").trim() || null,
                  ...(String(fd.get("issueDate") ?? "").trim() ? { issuedAt: new Date(String(fd.get("issueDate"))) } : {}),
                  dueDate: fd.get("dueDate") ? new Date(String(fd.get("dueDate"))) : null,
                  invoiceType: ((): InvoiceType => {
                    const t = String(fd.get("invoiceType") ?? "SERVICE").trim();
                    return (["REPAIR", "SERVICE", "MERCHANDISE", "CONTRACT", "OTHER"] as const).includes(t as InvoiceType) ? (t as InvoiceType) : "SERVICE";
                  })(),
                  ...(clientChanged ? { clientId: headerClientId } : {}),
                  ...(nameField !== undefined ? { customerName: nameField } : {}),
                },
              });
              if (nameField !== undefined && (target.customerName ?? null) !== nameField) {
                await writeSystemAuditEvent({
                  orgId, actorUserId: user.id, entityType: "Invoice", entityId: fdId,
                  action: "DOCUMENT_CUSTOMER_NAME_CHANGED",
                  summary: `${target.invoiceNumber}: name on invoice ${target.customerName ? `"${target.customerName}"` : "(client's name)"} → ${nameField ? `"${nameField}"` : "(client's name)"}`,
                });
              }
              revalidatePath("/documents/invoices/" + fdId);
              revalidatePath("/documents/invoices");
              redirect(flash(`/documents/invoices/${fdId}`, "Invoice saved"));
            }

            // Lines changed. A paid invoice's lines stay as paid: corrections go
            // through a credit note.
            if (target.status === "PAID") {
              redirect(flashError(`/documents/invoices/${fdId}`, "A paid invoice's lines cannot be changed. Issue a credit note instead."));
            }

            // Stock check up front (friendly message); the in-txn guarded
            // write below covers the race. Old lines are read before the
            // transaction — they only change inside an edit save.
            const oldLinesForStock = await prisma.invoiceLine.findMany({
              where: { invoiceId: fdId, orgId },
              select: { sourceId: true, quantity: true, saleUomFactor: true },
            });
            const takeByPart = new Map<string, number>();
            for (const item of items) {
              if (!item.partId) continue;
              const factor = editTaxParts.find((p) => p.id === item.partId)?.saleUomFactor ?? 1;
              takeByPart.set(item.partId, (takeByPart.get(item.partId) ?? 0) + item.quantity * factor);
            }
            for (const [partId, baseQty] of takeByPart) {
              const available = editTaxParts.find((p) => p.id === partId)?.qtyOnHand ?? 0;
              const returning = oldLinesForStock
                .filter((l) => l.sourceId === partId)
                .reduce((s, l) => s + Math.abs(l.quantity) * (l.saleUomFactor ?? 1), 0);
              if (available + returning < baseQty) {
                const part = editTaxParts.find((p) => p.id === partId);
                redirect(`/documents/invoices/${fdId}?error=${encodeURIComponent(`Not enough stock for ${part?.name ?? "item"} — only ${available + returning} on hand after returns.`)}`);
              }
            }
            // Only re-point the invoice at a client that belongs to this org — a
            // forged clientId must not surface another tenant's name/phone on the PDF.
            const requestedClientId = String(fd.get("clientId") ?? "").trim() || null;
            const clientId = requestedClientId
              ? (await prisma.client.findFirst({ where: { id: requestedClientId, orgId }, select: { id: true } }))?.id ?? null
              : null;

            await prisma.$transaction(async (tx) => {
              // Stock must follow the edit: return the old part lines, then
              // take the new ones (guarded, org-scoped). Deleting lines
              // without this drifted qtyOnHand on every quantity change.
              const oldLines = oldLinesForStock;
              const uomByPart = new Map<string, number>();
              for (const line of oldLines) {
                if (!line.sourceId) continue;
                const factor = line.saleUomFactor ?? 1;
                const baseQty = Math.abs(line.quantity) * factor;
                uomByPart.set(line.sourceId, factor);
                await tx.part.updateMany({
                  where: { id: line.sourceId, orgId },
                  data: { qtyOnHand: { increment: baseQty } },
                });
                await tx.partStockTransaction.create({
                  data: {
                    partId: line.sourceId,
                    orgId,
                    type: "IN",
                    quantity: baseQty,
                    reason: `Invoice edited (${invoice.invoiceNumber}): line removed`,
                    createdById: user.id,
                  },
                });
              }
              await tx.invoiceLine.deleteMany({ where: { invoiceId: fdId, orgId: orgId } });
              await tx.invoice.update({
                where: { id: fdId },
                data: {
                  subject: String(fd.get("subject") ?? "").trim() || null,
                  notes: String(fd.get("notes") ?? "").trim() || null,
                  ...(String(fd.get("issueDate") ?? "").trim() ? { issuedAt: new Date(String(fd.get("issueDate"))) } : {}),
                  dueDate: fd.get("dueDate") ? new Date(String(fd.get("dueDate"))) : null,
                  invoiceType: ((): InvoiceType => {
                    const t = String(fd.get("invoiceType") ?? "SERVICE").trim();
                    return (["REPAIR", "SERVICE", "MERCHANDISE", "CONTRACT", "OTHER"] as const).includes(t as InvoiceType) ? (t as InvoiceType) : "SERVICE";
                  })(),
                  ...(clientId ? { clientId } : {}),
                  ...(nameField !== undefined ? { customerName: nameField } : {}),
                  totalAmount,
                  lines: {
                    create: items.map((item, index) => ({
                      orgId: orgId,
                      sourceType: item.partId ? "Part" : "Custom",
                      sourceId: item.partId,
                      description: item.description,
                      quantity: item.quantity,
                      unitPrice: item.unitPrice,
                      discountAmount: item.discountAmount,
                      taxAmount: lineTaxes[index] ?? 0,
                      lineTotal: item.lineTotal,
                    })),
                  },
                },
              });
              // Take the new part lines (guarded: never below zero, org-scoped).
              const takeByPart = new Map<string, number>();
              for (const item of items) {
                if (!item.partId) continue;
                const factor = editTaxParts.find((p) => p.id === item.partId)?.saleUomFactor ?? 1;
                takeByPart.set(item.partId, (takeByPart.get(item.partId) ?? 0) + item.quantity * factor);
              }
              for (const [partId, baseQty] of takeByPart) {
                const moved = await tx.part.updateMany({
                  where: { id: partId, orgId, qtyOnHand: { gte: baseQty } },
                  data: { qtyOnHand: { decrement: baseQty } },
                });
                if (!moved.count) {
                  redirect(`/documents/invoices/${fdId}?error=${encodeURIComponent("Stock moved while saving — review quantities and try again.")}`);
                }
                await tx.partStockTransaction.create({
                  data: {
                    partId,
                    orgId,
                    type: "OUT",
                    quantity: baseQty,
                    reason: `Invoice edited (${invoice.invoiceNumber}): line added`,
                    createdById: user.id,
                  },
                });
              }
              await syncInvoicePaymentState(tx, { orgId: orgId, invoiceId: fdId, baseCurrency: currency, actorUserId: user.id });
            });

            revalidatePath("/documents/invoices/" + fdId);
            revalidatePath("/documents/invoices");
          }}
          editInvoiceId={invoice.id}
          editInitialData={editInitialData}
          canRenameCustomer={user.role === "ADMIN"}
          customerNamePlaceholder={clientDisplayName(invoice.client, "Client's name")}
        />
      )}
    </>
  );
}
