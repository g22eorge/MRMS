import { costsFor } from "@/lib/inventory/cost-privacy";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { loadSalesPeople, resolveSalesPersonId } from "@/lib/sales/sales-person";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { flash, flashError } from "@/lib/flash";
import { enumLabel } from "@/lib/labels";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { clientDisplayName } from "@/lib/client-name";
import { invoiceCustomerFixed } from "@/lib/billing/document-customer";
import { prisma, toClientSafe } from "@/lib/prisma";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { creditAllowedSummary, creditLimitMessage, overCreditLimit } from "@/lib/commercial/credit-limit";
import { serialsByInvoiceLine } from "@/lib/documents/line-serials";
import { parseSerials } from "@/lib/inventory/serials";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { getCurrentUserRole } from "@/lib/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { ownDocumentsOnly } from "@/lib/nav/page-access";
import { formatMoney, normalizeCurrency, roundMoney } from "@/lib/currency";
import { exchangeDifference } from "@/lib/currency/settings";
import { findLineBelowMinimum } from "@/lib/commercial/price-floor";
import { computeVat } from "@/lib/commercial/vat";
import { formatEATDate, eatDateKey } from "@/lib/date-eat";
import { DataTable } from "@/components/ui/DataTable";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import Link from "next/link";
import { sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { recordOnUserBranch } from "../../branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { shareInvoiceDocument } from "@/lib/notifications/share-document";
import { DocumentActionBar } from "@/components/documents/DocumentActionBar";
import { DocumentSummaryRail } from "@/components/documents/DocumentSummaryRail";
import { CollectPaymentButton } from "@/components/documents/CollectPaymentButton";
import { TAX_WITHHELD_NOTE } from "@/lib/commercial/invoice-payments";
import { InvoiceMoreMenu } from "@/components/documents/InvoiceMoreMenu";
import { MenuActionButton, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { InvoiceCreateDialog } from "../InvoiceCreateDialog";

import { createDeliveryNoteFromInvoice } from "@/lib/commercial/delivery-note-from-invoice";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { StockRefused } from "@/lib/inventory/stock";
import { grnOfReason, invoiceMovesStock, matchMoves, MatchRefused, replaceInvoiceLines } from "@/lib/commercial/invoice-stock";
import { findLineWithoutSource, invoiceTypeFor, lineWithoutSourceMessage } from "@/lib/commercial/invoice-type";
import { getOrgModules } from "@/lib/module-access";
import { MatchToStock, UndoStockMatch } from "./MatchToStock";
import { AddToInventory } from "./AddToInventory";
import { canAddToInventory, canMatchStock, purchasePageFor } from "./match-rule";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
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
const cardHeadClass = "border-b border-[var(--line)] px-4 py-3 text-[0.6875rem] font-bold text-[var(--ink-muted)]";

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
  // Whoever may open the invoices list may open an invoice on it; sales staff
  // are limited to the ones they raised by the query below.
  if (
    !(
      can.viewFinancials(user) ||
      ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role) ||
      can.createInvoices(user)
    )
  ) {
    redirect("/dashboard");
  }
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;
  const sw = await loadScreenWords(orgId);

  const { id: ref } = await params;
  const id = await recordId("invoice", ref, orgId);
  // Every query below is explicitly scoped by orgId, so the fully-typed prisma
  // client (which preserves select inference) is used directly.
  const db = prisma;

  const invoice = await db.invoice.findFirst({
    // Sales staff open only the invoices they raised.
    where: { id, orgId: orgId, ...branchWhere(user), ...(ownDocumentsOnly(user) ? { createdById: user.id } : {}) },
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
      salesPersonId: true,
      createdById: true,
      salesPerson: { select: { name: true } },
      createdBy: { select: { name: true } },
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
          stockTakenQty: true, costAtSale: true,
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
        select: { id: true, refundNumber: true, amount: true, currency: true, method: true, refundedAt: true, creditNoteId: true },
        orderBy: { refundedAt: "desc" },
      },
      payments: {
        select: {
          id: true,
          amount: true,
          currency: true,
          exchangeRateToBase: true,
          receivedAt: true,
          method: true,
          kind: true,
          note: true,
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
  const isForeignInvoice = invoiceCurrency !== baseCurrency;
  // What the rate moved between raising the invoice and being paid, in the
  // home currency. Shown only; nothing is posted for it.
  const fxDifference = exchangeDifference(invoice, invoice.payments, baseCurrency);
  const balance = owed.doc.balance;
  const isVoid = invoice.status === "VOID";
  const isPaid = invoice.status === "PAID" || (total > 0 && balance <= 0);
  const tradeOrg = sw.staged;
  // Settled by a credit note rather than money: never stamped Paid.
  const creditedOff = isPaid && tradeOrg && credited > 0 && owed.netPaid < total;
  const isOverdue = !isPaid && !isVoid && !!invoice.dueDate && new Date(invoice.dueDate) < new Date();
  const canSend = can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);
  const canVoid = can.voidInvoices(user) || (can.undoSales(user) && ["ADMIN", "OPS"].includes(user.role));

  // ---- Send actions (WhatsApp / email) — work for standalone AND job-linked
  // invoices, log to the outbox, and give the user feedback via ?sent=. ----
  async function sendInvoiceWhatsAppAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org: sendOrg } = await requireOrgSession();
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "invoice", id))) return;
    const ok = await shareInvoiceDocument({ orgId: actorOrg, invoiceId: id, channel: "whatsapp" });
    redirect(`/documents/invoices/${id}?sent=${ok ? "whatsapp" : "failed"}`);
  }
  async function sendInvoiceEmailAction() {
    "use server";
    const { user: actor, orgId: actorOrg, org } = await requireOrgSession();
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "invoice", id))) return;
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
    await assertModule(actorOrg, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(can.viewFinancials(actor) || ["ADMIN", "OPS", "FRONT_DESK"].includes(actor.role))) return;
    if (!(await recordOnUserBranch(actor, actorOrg, "invoice", id))) return;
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

  // Whether this person may match its lines to stock: not a repair (its parts
  // are on the job), a void invoice or one with a credit note.
  const matchable =
    canMatchStock(user) && !isVoid && !invoice.job && invoice.invoiceType !== "REPAIR" && invoice.creditNotes.length === 0;
  const modules = await getOrgModules(orgId);
  const canMatch = matchable && modules.has("INVENTORY");
  const needsMatch = canMatch && (!invoice.lines.length || invoice.lines.some((l) => !(l.stockTakenQty > 0)));
  const stockOptions = needsMatch
    ? toClientSafe(await db.part.findMany({
        where: { orgId, isActive: true },
        select: { id: true, sku: true, name: true, unitCost: true, qtyOnHand: true, saleUomFactor: true, trackSerials: true },
        orderBy: { name: "asc" },
      }).then(costsFor(user)))
    : [];
  const takenPartIds = invoice.lines.flatMap((l) => (l.stockTakenQty > 0 && l.sourceId ? [l.sourceId] : []));
  const takenParts = new Map(
    takenPartIds.length
      ? (await db.part.findMany({ where: { orgId, id: { in: takenPartIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name])
      : [],
  );
  const moves = canMatch ? await matchMoves(db, orgId, invoice.lines.filter((l) => l.stockTakenQty > 0).map((l) => l.id)) : [];
  const matchedLineIds = new Set(moves.map((m) => m.sourceId));
  // Lines sold at a cost nobody has added yet, and the purchase to add it on.
  const grnOf = new Map([...moves].reverse().flatMap((m) => {
    const grnNumber = grnOfReason(m.reason);
    return grnNumber ? [[m.sourceId, grnNumber] as const] : [];
  }));
  const poOfGrn = new Map(
    grnOf.size
      ? (await db.goodsReceived.findMany({ where: { orgId, grnNumber: { in: [...grnOf.values()] }, ...branchWhere(user) }, select: { grnNumber: true, poId: true } })).map((g) => [g.grnNumber, g.poId])
      : [],
  );
  const canAdd = needsMatch && canAddToInventory(user, modules);
  const suppliers = canAdd
    ? await db.supplier.findMany({ where: { orgId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })
    : [];
  const purchaseHref = purchasePageFor(user, modules);

  // ---- Edit dialog data (loaded only when ?edit=1) ----
  const sp = searchParams ? await searchParams : {};
  const isEdit = sp.edit === "1";
  const sent = typeof sp.sent === "string" ? sp.sent : undefined;
  const clients = isEdit ? await db.client.findMany({
    where: { orgId: orgId },
    select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, wholesale: true },
    orderBy: { fullName: "asc" },
  }) : [];
  const leads = isEdit ? await db.lead.findMany({
    where: { orgId: orgId, ...branchWhere(user) },
    select: { id: true, fullName: true, phone: true, email: true, organization: true, interest: true },
    orderBy: { fullName: "asc" },
  }) : [];
  const jobs = isEdit ? await db.job.findMany({
    where: { orgId: orgId, ...branchWhere(user) },
    select: { id: true, jobNumber: true, brand: true, model: true, client: { select: { fullName: true, phone: true, address: true, organization: true } } },
    orderBy: { receivedAt: "desc" },
  }) : [];
  const parts = isEdit ? await db.part.findMany({
    where: { orgId: orgId },
    select: { id: true, sku: true, name: true, unitCost: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, trackSerials: true, saleUomFactor: true, qtyOnHand: true },
    orderBy: { name: "asc" },
  }).then(costsFor(user)) : [];
  const taxRates = isEdit ? await db.taxRate.findMany({
    where: { orgId: orgId },
    select: { id: true, name: true, code: true, rate: true, isDefault: true },
  }) : [];
  const lineSerials = await serialsByInvoiceLine(orgId, invoice.lines.map((l) => l.id));
  const salesPeople = isEdit ? await loadSalesPeople(db, orgId, user) : [];
  const editInitialData = isEdit ? {
    salesPersonId: invoice.salesPersonId ?? invoice.createdById ?? "",
    clientId: invoice.client?.id ?? "",
    customerName: invoice.customerName ?? "",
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
        // Already on the invoice: not asked again when it is edited.
        isService: l.sourceType !== "Part",
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: gross > 0 && l.discountAmount > 0 ? Number(((l.discountAmount / gross) * 100).toFixed(8)) : 0,
        serials: lineSerials.get(l.id) ?? [],
      };
    }),
  } : undefined;
  const customerFixed = isEdit ? await invoiceCustomerFixed(orgId, id) : null;
  const canOverrideDiscountEdit = isEdit ? can.overrideDiscount(user) : false;
  // ---- End edit dialog data ----

  const status: { label: string; tone: BadgeTone } =
    isVoid ? { label: "Void", tone: "danger" }
      // Settled by a credit note, not money (a trade job's cleared bill).
      : creditedOff ? { label: "Credited", tone: "neutral" }
      : isPaid ? { label: "Paid", tone: "success" }
        : paidAmount > 0 ? { label: "Partially paid", tone: "warning" }
          : isOverdue ? { label: "Overdue", tone: "danger" }
            : { label: STATUS_LABEL[invoice.status] ?? invoice.status, tone: INVOICE_STATUS_TONES[invoice.status] ?? "sky" };

  // Only people the payment endpoint accepts get the button; for anyone else
  // it opened a form that answered "Unauthorized".
  const canCollectPayment = can.approveInvoices(user);
  const primary = !isPaid && !isVoid && canCollectPayment ? (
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
      <Link prefetch={false} href={`/api/invoices/${invoice.id}/pdf`} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">PDF</Link>
      <Link href={`/documents/invoices/${linkRef(invoice.invoiceNumber, invoice.id)}?edit=1`} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem] font-medium">Edit</Link>
    </>
  );

  // Less-used document steps sit in the menu, so the header holds the main
  // action and the everyday ones (design review Z3c).
  const offersDeliveryNote = !isVoid && canSend;
  // Same roles as the Credit Notes screen.
  const offersCreditNote = !isVoid && invoice.status !== "DRAFT" && can.issueCreditNotes(user);
  const moreItems = offersDeliveryNote || offersCreditNote ? (
    <>
      {offersDeliveryNote ? (
        invoice.deliveryNotes.length > 0 ? (
          <MenuActionLink href={`/documents/delivery-notes/${invoice.deliveryNotes[0].id}`}>Delivery note</MenuActionLink>
        ) : (
          <form action={createDeliveryNoteAction}>
            <MenuActionButton icon="open">Create delivery note</MenuActionButton>
          </form>
        )
      ) : null}
      {offersCreditNote ? (
        <MenuActionLink href={`/documents/credit-notes?source=invoice:${invoice.id}`}>Issue credit note</MenuActionLink>
      ) : null}
    </>
  ) : null;

  const related = invoice.job
    ? [{ label: invoice.job.jobNumber, href: `/jobs/${linkRef(invoice.job.jobNumber, invoice.job.id)}`, sub: (sw.staged ? invoice.job.model : shownDeviceName(invoice.job.brand, invoice.job.model)) || "Job" }]
    : [];

  const rows = [
    { label: "Issued", value: formatEATDate(invoice.issuedAt) },
    { label: "Due", value: invoice.dueDate ? formatEATDate(invoice.dueDate) : "—" },
    { label: "Type", value: invoice.invoiceType === "REPAIR" && sw.staged ? "Job" : enumLabel(invoice.invoiceType) },
    ...((invoice.salesPerson ?? invoice.createdBy) ? [{ label: "Salesperson", value: (invoice.salesPerson ?? invoice.createdBy)!.name }] : []),
    // When paid in full the headline already is the total.
    ...(isPaid && credited <= 0 ? [] : [{ label: "Total", value: formatMoney(total, invoiceCurrency) }]),
    ...(credited > 0 ? [{ label: "Credited", value: `−${formatMoney(credited, invoiceCurrency)}` }] : []),
    ...(paidAmount > 0 && !(isPaid && credited <= 0) ? [{ label: "Paid", value: formatMoney(owed.netPaid, invoiceCurrency) }] : []),
    ...(isForeignInvoice
      ? [
          invoice.exchangeRateToBase
            ? { label: "Exchange rate", value: `1 ${invoiceCurrency} = ${formatMoney(invoice.exchangeRateToBase, baseCurrency)}` }
            : { label: "Exchange rate", value: "Needs a rate" },
        ]
      : []),
    ...(fxDifference !== 0
      ? [{ label: fxDifference > 0 ? "Exchange gain" : "Exchange loss", value: formatMoney(Math.abs(fxDifference), baseCurrency) }]
      : []),
    ...(owed.doc.inFavour > 0 ? [{ label: "Credit remaining", value: formatMoney(owed.doc.inFavour, invoiceCurrency) }] : []),
  ];

  const headline: { label: string; value: string; tone: "ink" | "good" | "warn" | "crit" } = isPaid
    ? credited > 0
      ? { label: "Settled", value: formatMoney(Math.max(0, balance), invoiceCurrency), tone: "good" }
      : { label: "Paid in full", value: formatMoney(total, invoiceCurrency), tone: "good" }
    : { label: "Balance due", value: formatMoney(balance, invoiceCurrency), tone: isOverdue ? "crit" : "warn" };

  // One line's description with its stock note and match controls; the same
  // on the laptop table and the phone card.
  const lineDetail = (row: (typeof invoice.lines)[number]) => (
                          <div>
                            <span className="font-medium">{row.description}</span>
                            {lineSerials.has(row.id) ? <span className="mono mt-0.5 block text-[0.6875rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{lineSerials.get(row.id)?.join(", ")}</span> : null}
                            {row.stockTakenQty > 0 ? (
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.75rem] text-[var(--ink-muted)]">
                                <span>From stock: {(row.sourceId && takenParts.get(row.sourceId)) || "item removed"}</span>
                                {canMatch && row.sourceId && takenParts.has(row.sourceId) && matchedLineIds.has(row.id) ? (
                                  <UndoStockMatch invoiceId={invoice.id} lineId={row.id} partName={takenParts.get(row.sourceId) ?? ""} taken={row.stockTakenQty} />
                                ) : null}
                                {canMatch && !(Number(row.costAtSale) > 0) ? (() => {
                                  const poId = poOfGrn.get(grnOf.get(row.id) ?? "");
                                  return poId && purchaseHref
                                    ? <Link href={`/inventory/purchase-orders/${shortId(poId)}#cost`} className="font-semibold text-amber-700 hover:underline dark:text-amber-400">Cost needed</Link>
                                    : <span className="font-semibold text-amber-700 dark:text-amber-400">Cost needed</span>;
                                })() : null}
                              </div>
                            ) : canMatch ? (
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3">
                                <MatchToStock
                                  invoiceId={invoice.id}
                                  lineId={row.id}
                                  description={row.description}
                                  quantity={row.quantity}
                                  options={stockOptions}
                                  suggestedPartId={row.sourceType === "Part" && stockOptions.some((o) => o.id === row.sourceId) ? row.sourceId : null}
                                  currency={baseCurrency}
                                  paid={invoice.status === "PAID" && !creditedOff}
                                  purchaseHref={purchaseHref}
                                />
                                {canAdd ? (
                                  <AddToInventory
                                    invoiceId={invoice.id}
                                    lineId={row.id}
                                    description={row.description}
                                    quantity={row.quantity}
                                    options={stockOptions}
                                    suggestedPartId={row.sourceType === "Part" ? row.sourceId : null}
                                    suppliers={suppliers}
                                    currency={baseCurrency}
                                  />
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        );

  return (
    <>
      <RecordAddress kind="invoice" id={id} orgId={orgId} />
      <section className="space-y-4 pb-20">
        <DocumentActionBar
          backHref="/documents/invoices"
          title={`Invoice ${invoice.invoiceNumber}`}
          status={status}
          primary={primary}
          secondary={secondary}
          overflow={
            <InvoiceMoreMenu invoiceId={invoice.id} canVoid={canVoid} isVoid={isVoid}>
              {moreItems}
            </InvoiceMoreMenu>
          }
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
              <div className={cardHeadClass}>Line items</div>
              {invoice.lines.length ? (
                <>
                  <DataTable
                    frameless
                    rows={invoice.lines}
                    getRowKey={(l) => l.id}
                    dense
                    renderMobileCard={(row) => (
                      <div className="space-y-1 px-4 py-3">
                        {lineDetail(row)}
                        <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
                          <span className="mono tabular-nums text-[var(--ink-muted)]">
                            {row.quantity} × {formatMoney(row.unitPrice, invoiceCurrency)}
                            {row.taxAmount ? ` · tax ${formatMoney(row.taxAmount, invoiceCurrency)}` : ""}
                          </span>
                          <span className="mono font-bold tabular-nums">{formatMoney(row.lineTotal, invoiceCurrency)}</span>
                        </div>
                      </div>
                    )}
                    columns={[
                      {
                        key: "description",
                        header: "Description",
                        cell: (row) => lineDetail(row),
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
                        cell: (row) => <span className="mono tabular-nums">{formatMoney(row.unitPrice, invoiceCurrency)}</span>,
                      },
                      {
                        key: "tax",
                        header: "Tax",
                        align: "right",
                        className: "min-w-[100px] whitespace-nowrap",
                        cell: (row) => (
                          <span className="mono tabular-nums">
                            {row.taxAmount ? formatMoney(row.taxAmount, invoiceCurrency) : "—"}
                          </span>
                        ),
                      },
                      {
                        key: "total",
                        header: "Amount",
                        align: "right",
                        className: "min-w-[100px] whitespace-nowrap",
                        cell: (row) => <span className="mono font-bold tabular-nums">{formatMoney(row.lineTotal, invoiceCurrency)}</span>,
                      },
                    ]}
                  />
                  <div className="flex flex-col items-end gap-1 border-t border-[var(--line)] px-4 py-3">
                    <div className="flex w-full max-w-xs justify-between text-[0.8125rem]">
                      <span className="text-[var(--ink-muted)]">Subtotal</span>
                      <span className="mono font-medium">{formatMoney(subtotal, invoiceCurrency)}</span>
                    </div>
                    <div className="flex w-full max-w-xs justify-between text-[0.8125rem]">
                      <span className="text-[var(--ink-muted)]">Tax</span>
                      <span className="mono font-medium">{formatMoney(taxTotal, invoiceCurrency)}</span>
                    </div>
                    <div className="flex w-full max-w-xs justify-between border-t border-[var(--line)] pt-1 text-[0.875rem]">
                      <span className="font-bold">Total</span>
                      <span className="mono font-black">{formatMoney(subtotal + taxTotal, invoiceCurrency)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 p-4 text-[0.8125rem] text-[var(--ink-muted)]">
                  <span>No items.</span>
                  {canMatch && total > 0 ? (
                    <MatchToStock
                      invoiceId={invoice.id}
                      lineId={null}
                      description={invoice.subject || `Invoice ${invoice.invoiceNumber}`}
                      quantity={1}
                      options={stockOptions}
                      currency={baseCurrency}
                      paid={invoice.status === "PAID" && !creditedOff}
                      purchaseHref={purchaseHref}
                    />
                  ) : null}
                  {canAdd && total > 0 ? (
                    <AddToInventory
                      invoiceId={invoice.id}
                      lineId={null}
                      description={invoice.subject || `Invoice ${invoice.invoiceNumber}`}
                      quantity={1}
                      options={stockOptions}
                      suppliers={suppliers}
                      currency={baseCurrency}
                    />
                  ) : null}
                </div>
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
                <div className={cardHeadClass}>Payment history</div>
                <DataTable
                  frameless
                  rows={invoice.payments}
                  getRowKey={(p) => p.id}
                  empty="No payments."
                  columns={[
                    { key: "date", header: "Date", className: "whitespace-nowrap", cell: (row) => formatEATDate(row.receivedAt) },
                    { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap tabular-nums", cell: (row) => formatMoney(row.amount, normalizeCurrency(row.currency, baseCurrency)) },
                    { key: "method", header: "Method", cell: (row) => (row.kind === "ADJUSTMENT" && row.note === TAX_WITHHELD_NOTE ? "Tax withheld" : enumLabel(row.method)) },
                    { key: "reference", header: "Reference", className: "max-w-[180px]", cell: (row) => <span className="block truncate" title={row.reference ?? undefined}>{row.reference ?? "—"}</span> },
                    { key: "by", header: "Recorded by", className: "whitespace-nowrap", cell: (row) => row.createdBy?.name ?? "—" },
                    {
                      key: "receipt",
                      header: "Receipt",
                      className: "whitespace-nowrap",
                      cell: (row) => {
                        const receipt = invoice.receipts.find((r) => r.paymentId === row.id);
                        // The receipt page is keyed by the payment, as the receipts list links it.
                        return receipt ? (
                          <Link href={`/documents/receipts/${linkRef(receipt.receiptNumber, row.id)}`} className="mono text-[var(--accent)] hover:underline">
                            {docNo(receipt.receiptNumber)}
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
                <div className={cardHeadClass}>Credit notes &amp; refunds</div>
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
                          <Link href={`/documents/credit-notes/${linkRef(row.creditNoteNumber, row.id)}`} className="mono text-[var(--accent)] hover:underline">
                            {docNo(row.creditNoteNumber)}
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
                        cell: (row) => formatMoney(row.totalAmount, normalizeCurrency(row.currency, baseCurrency)),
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
                          <Link href={`/documents/refunds/${linkRef(row.refundNumber, shortId(row.id))}`} className="text-[var(--accent)] hover:underline">
                            {row.refundNumber ? <span className="mono">{docNo(row.refundNumber)}</span> : null}{row.refundNumber ? " · " : ""}{formatEATDate(row.refundedAt)}
                          </Link>
                        ),
                      },
                      { key: "method", header: "Method", cell: (row) => enumLabel(row.method) },
                      {
                        key: "against",
                        header: "Against",
                        cell: (row) => {
                          const cn = invoice.creditNotes.find((c) => c.id === row.creditNoteId);
                          return cn ? <span className="mono">{docNo(cn.creditNoteNumber)}</span> : <span className="text-[var(--ink-muted)]">—</span>;
                        },
                      },
                      {
                        key: "amount",
                        header: "Amount",
                        align: "right",
                        className: "whitespace-nowrap tabular-nums",
                        cell: (row) => formatMoney(row.amount, normalizeCurrency(row.currency, baseCurrency)),
                      },
                    ]}
                  />
                )}
              </div>
            )}

            {invoice.deliveryNotes.length > 0 && (
              <div className={cardClass}>
                <div className={cardHeadClass}>Delivery notes</div>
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
                        <Link href={`/documents/delivery-notes/${linkRef(row.deliveryNoteNumber, row.id)}`} className="mono text-[var(--accent)] hover:underline">
                          {docNo(row.deliveryNoteNumber)}
                        </Link>
                      ),
                    },
                    { key: "date", header: "Delivered", cell: (row) => formatEATDate(row.deliveredAt) },
                    { key: "method", header: "Method", cell: (row) => enumLabel(row.deliveryMethod) },
                    { key: "by", header: "Delivered by", cell: (row) => row.deliveredByName },
                    { key: "receivedBy", header: "Received by", cell: (row) => row.receivedByName },
                  ]}
                />
              </div>
            )}
          </div>

          {/* Summary rail, sticky so the left column stays useful while the
              payment and credit tables scroll. Related lists only the job and
              no activity trail: receipts, credit notes, refunds, delivery
              notes and payments each already have their own table, and the
              issue date is under Details. */}
          <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
            <DocumentSummaryRail
              headline={headline}
              rows={rows}
              client={invoice.client}
              related={related}
            />
          </div>
        </div>
      </section>

      {isEdit && (
        <InvoiceCreateDialog
          currency={invoiceCurrency}
          canOverrideDiscount={canOverrideDiscountEdit}
          clients={toClientSafe(clients)}
          leads={toClientSafe(leads)}
          jobs={toClientSafe(jobs)}
          parts={toClientSafe(parts)}
          taxRates={toClientSafe(taxRates)}
          defaultTaxApplicable={taxTotal > 0}
          defaultTaxRate={subtotal > 0 ? Number(((taxTotal / subtotal) * 100).toFixed(2)) : 0}
          defaultTaxLabel="VAT"
          purchaseHref={purchaseHref}
          tracksStock={modules.has("INVENTORY")}
          canAddItems={can.manageInventory(user)}
          action={async (fd: FormData) => {
            "use server";
            // A server action is its own request: the session, the write gate
            // and the role are checked here, not taken from the page render.
            // These shadow the page's own `user` and `orgId` on purpose.
            const { user, orgId, org } = await requireOrgSession();
            await assertModule(orgId, "INVOICING");
            assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
            if (!(can.createInvoices(user) || can.approveInvoices(user))) redirect(flashError("/documents/invoices", "You cannot edit invoices."));
            const fdId = String(fd.get("invoiceId") ?? "").trim();
            if (!fdId) return;

            // Tenant + status guard. A void invoice is never edited; a paid one
            // may still change its header (name, subject, notes, dates), but
            // not its lines (see below). This used to return silently.
            // Staff limited to a branch edit that branch's invoices only (ADR-012).
            if (!(await recordOnUserBranch(user, orgId, "invoice", fdId))) redirect(flashError("/documents/invoices", "Invoice not found."));
            // Someone limited to their own documents edits only those (as the page shows).
            if (ownDocumentsOnly(user) && !(await prisma.invoice.findFirst({ where: { id: fdId, orgId, createdById: user.id }, select: { id: true } }))) {
              redirect(flashError("/documents/invoices", "Invoice not found."));
            }
            const target = await prisma.invoice.findFirst({
              where: { id: fdId, orgId: orgId },
              select: { id: true, status: true, invoiceType: true, currency: true, exchangeRateToBase: true, totalAmount: true, paidAmount: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, clientId: true, invoiceNumber: true, customerName: true, salesPersonId: true, createdById: true },
            });
            if (!target) redirect(flashError("/documents/invoices", "Invoice not found."));
            if (target.status === "VOID") redirect(flashError(`/documents/invoices/${fdId}`, "A void invoice cannot be edited."));

            // Customer name printed on the invoice: admins only, and only this
            // field; it never moves the invoice to another client.
            const nameField = user.role === "ADMIN" && fd.has("customerName")
              ? (String(fd.get("customerName") ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null)
              : undefined;
            // On the free plan the customer is fixed once it is sent or paid.
            const sentClientId = String(fd.get("clientId") ?? "").trim() || null;
            if ((nameField !== undefined && nameField !== (target.customerName ?? null)) || (sentClientId && sentClientId !== target.clientId)) {
              const fixed = await invoiceCustomerFixed(orgId, fdId);
              if (fixed) redirect(flashError(`/documents/invoices/${fdId}`, fixed));
            }

            // Who the sale is credited to. Left as it is when the form sends none.
            const currentSeller = target.salesPersonId ?? target.createdById ?? null;
            const sellerField = fd.has("salesPersonId")
              ? await resolveSalesPersonId(prisma, orgId, fd.get("salesPersonId"), currentSeller).catch(() => undefined)
              : currentSeller;
            if (sellerField === undefined) redirect(flashError(`/documents/invoices/${fdId}`, "That salesperson is not an active member of this business."));
            const sellerChanged = sellerField !== currentSeller;
            const auditSeller = async () => {
              if (!sellerChanged) return;
              await writeSystemAuditEvent({
                orgId, actorUserId: user.id, entityType: "Invoice", entityId: fdId,
                action: "DOCUMENT_SALESPERSON_CHANGED",
                summary: `${target.invoiceNumber}: salesperson changed`,
              });
            };

            const taxApplicable = String(fd.get("taxApplicable") ?? "") === "1";
            const requestedTaxRate = Number(String(fd.get("taxRate") ?? "0").trim());
            const taxRate = taxApplicable ? Math.min(Math.max(Number.isFinite(requestedTaxRate) ? requestedTaxRate : 0, 0), 100) : 0;
            const canDisc = can.overrideDiscount(user);

            let rawItems: Array<{ partId?: string | null; isService?: boolean; description?: string; quantity?: number; unitPrice?: number; discount?: number; serials?: string[] }> = [];
            try { const p = JSON.parse(String(fd.get("items") ?? "[]")); if (Array.isArray(p)) rawItems = p; } catch {}
            const items = rawItems
              .map((item) => {
                const description = sanitizeText(String(item.description ?? ""));
                const quantity = Number(item.quantity);
                const unitPrice = Number(item.unitPrice);
                const gross = (Number.isFinite(quantity) ? quantity : 0) * (Number.isFinite(unitPrice) ? unitPrice : 0);
                const discountPercent = canDisc ? Math.min(Math.max(Number(item.discount) || 0, 0), 100) : 0;
                const discountAmount = gross * (discountPercent / 100);
                return { partId: item.partId || null, description, quantity, unitPrice, discountAmount, lineTotal: gross - discountAmount, serials: parseSerials(Array.isArray(item.serials) ? item.serials.join("\n") : "") };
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
                  select: { id: true, taxable: true, taxRate: true, saleUomFactor: true, name: true, qtyOnHand: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, trackSerials: true },
                })
              : [];
            const editTaxByPart = new Map(editTaxParts.map((p) => [p.id, p]));
            const savedLines = await prisma.invoiceLine.findMany({
              where: { invoiceId: fdId, orgId },
              select: { id: true, description: true, quantity: true, unitPrice: true, discountAmount: true, taxAmount: true, sourceType: true, sourceId: true },
              orderBy: { createdAt: "asc" },
            });
            const savedSerials = await prisma.itemSerial.findMany({
              where: { orgId, invoiceLineId: { in: savedLines.map((line) => line.id) } },
              select: { invoiceLineId: true, serial: true },
            });
            // A line matched to stock after it was sold keeps the tax it was
            // sold with, even where its item is exempt or has its own rate.
            const sameLine = (line: (typeof savedLines)[number], item: (typeof items)[number]) =>
              line.description === item.description && Math.abs(line.quantity - item.quantity) < 0.01 && Math.abs(line.unitPrice - item.unitPrice) < 0.01 &&
              Math.abs((line.discountAmount ?? 0) - item.discountAmount) < 0.01 && (line.sourceType === "Part" ? line.sourceId : null) === (item.partId ?? null);
            const lineTaxes = items.map((item) => {
              const chosen = computeVat(item.lineTotal, { applicable: taxRate > 0, ratePercent: taxRate, inclusive: false }).vatAmount;
              if (chosen > 0 && savedLines.some((line) => sameLine(line, item) && Math.abs(line.taxAmount - chosen) < 1)) return chosen;
              const part = item.partId ? editTaxByPart.get(item.partId) : undefined;
              const taxable = part ? part.taxable : true;
              const rate = taxable ? (part?.taxRate ?? taxRate) : 0;
              return computeVat(item.lineTotal, { applicable: taxRate > 0, ratePercent: rate, inclusive: false }).vatAmount;
            });
            const newSubtotal = roundMoney(items.reduce((s, i) => s + i.lineTotal, 0), invoiceCurrency);
            const newTax = roundMoney(lineTaxes.reduce((sum, tax) => sum + tax, 0), invoiceCurrency);
            const totalAmount = roundMoney(newSubtotal + newTax, invoiceCurrency);
            // Lines and total unchanged: save the header only. The lines, the
            // stock and the payments are left exactly as they are, so changing
            // the name (or subject, notes, dates) never rebuilds the invoice.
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
                  (line.sourceType === "Part" ? line.sourceId : null) === (item.partId ?? null) &&
                  // Naming the units later, or changing which were sold, is a change.
                  (!editTaxParts.find((p) => p.id === item.partId)?.trackSerials ||
                    [...item.serials].sort().join() === savedSerials.filter((unit) => unit.invoiceLineId === line.id).map((unit) => unit.serial).sort().join())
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
                  ...(clientChanged ? { clientId: headerClientId } : {}),
                  ...(nameField !== undefined ? { customerName: nameField } : {}),
                  ...(sellerChanged ? { salesPersonId: sellerField } : {}),
                },
              });
              await auditSeller();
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
            const unsourced = (await getOrgModules(orgId)).has("INVENTORY") ? findLineWithoutSource(rawItems) : undefined;
            if (unsourced) redirect(flashError(`/documents/invoices/${fdId}`, lineWithoutSourceMessage(sanitizeText(String(unsourced.description)))));

            // A product's selling price is its minimum, as on a new invoice.
            // The minimum is in the home currency, so an invoice in another
            // currency is compared at its own rate. A line whose price is not
            // lower than the one already saved for that product is let
            // through: its minimum may have been raised since. An invoice in
            // another currency that still has no rate cannot be compared and
            // is not checked; it is on the "needs a rate" list in Settings.
            const editRateToHome =
              invoiceCurrency === baseCurrency ? 1 : target.exchangeRateToBase && target.exchangeRateToBase > 0 ? target.exchangeRateToBase : null;
            const billedClient = await prisma.client.findFirst({ where: { id: headerClientId ?? target.clientId ?? "", orgId }, select: { id: true, wholesale: true } });
            if (editRateToHome !== null) {
              const billed = (lines: { id?: string | null; quantity: number }[], partId: string | null) =>
                lines.reduce((sum, line) => (line.id === partId ? sum + line.quantity : sum), 0);
              // A price given for 12 does not stand for 1 when the person may not change prices.
              const stillStands = (partId: string | null) => can.changePrices(user)
                || billed(items.map((item) => ({ id: item.partId, quantity: item.quantity })), partId)
                  >= billed(savedLines.map((line) => ({ id: line.sourceId, quantity: line.quantity })), partId);
              const belowMinimum = findLineBelowMinimum(items, editTaxParts, {
                rateToHome: editRateToHome,
                wholesaleClient: billedClient?.wholesale,
                alreadySaved: savedLines
                  .filter((line) => line.sourceType === "Part" && line.sourceId && stillStands(line.sourceId))
                  .map((line) => ({ partId: line.sourceId, unitPrice: line.unitPrice })),
              });
              if (belowMinimum) {
                redirect(flashError(`/documents/invoices/${fdId}`, `${belowMinimum.part.name} cannot be invoiced below its minimum of ${formatMoney(belowMinimum.part.sellingPrice, baseCurrency)}.`));
              }
            }

            if (!can.changePrices(user) && items.some((item) => savedLines.some((line) =>
              (item.partId ? line.sourceId === item.partId : line.description === item.description) && item.unitPrice < line.unitPrice - 0.005))) {
              redirect(flashError(`/documents/invoices/${fdId}`, "You are not allowed to lower a price."));
            }

            // A bigger bill, or another client's, must fit the credit limit (ADR-015).
            const grows = totalAmount > target.totalAmount + 0.005 || clientChanged;
            const overLimit = grows && target.status !== "DRAFT"
              ? await overCreditLimit({
                  orgId, baseCurrency, clientId: billedClient?.id, except: { invoiceId: fdId },
                  adding: documentOwed({ ...target, totalAmount }, baseCurrency).base.owed,
                })
              : null;
            if (overLimit && !(user.role === "ADMIN" && String(fd.get("allowOverCredit") ?? "") === "1")) {
              redirect(flashError(`/documents/invoices/${fdId}`, creditLimitMessage(overLimit, baseCurrency)));
            }

            // Stock check up front (friendly message); the in-txn guarded
            // write below covers the race. Old lines are read before the
            // transaction — they only change inside an edit save.
            const oldLinesForStock = await prisma.invoiceLine.findMany({
              where: { invoiceId: fdId, orgId },
              select: { sourceId: true, stockTakenQty: true },
            });
            const takeByPart = new Map<string, number>();
            for (const item of items) {
              if (!item.partId) continue;
              const factor = editTaxParts.find((p) => p.id === item.partId)?.saleUomFactor ?? 1;
              takeByPart.set(item.partId, (takeByPart.get(item.partId) ?? 0) + item.quantity * factor);
            }
            // An invoice that never took stock (a converted quotation) takes
            // none when edited, so there is nothing to check for it.
            const movesStock = await invoiceMovesStock(prisma, orgId, fdId);
            for (const [partId, baseQty] of movesStock ? takeByPart : []) {
              const available = editTaxParts.find((p) => p.id === partId)?.qtyOnHand ?? 0;
              const returning = oldLinesForStock
                .filter((l) => l.sourceId === partId)
                // Only what the old lines actually took comes back (issue #24).
                .reduce((s, l) => s + l.stockTakenQty, 0);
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
              await tx.invoice.update({
                where: { id: fdId },
                data: {
                  subject: String(fd.get("subject") ?? "").trim() || null,
                  notes: String(fd.get("notes") ?? "").trim() || null,
                  ...(String(fd.get("issueDate") ?? "").trim() ? { issuedAt: new Date(String(fd.get("issueDate"))) } : {}),
                  dueDate: fd.get("dueDate") ? new Date(String(fd.get("dueDate"))) : null,
                  invoiceType: invoiceTypeFor({ current: target.invoiceType, sellsStock: items.some((item) => item.partId) }),
                  ...(clientId ? { clientId } : {}),
                  ...(nameField !== undefined ? { customerName: nameField } : {}),
                  ...(sellerChanged ? { salesPersonId: sellerField } : {}),
                  totalAmount,
                },
              });
              // Stock follows the edit: what the old lines took goes back,
              // the new part lines take theirs, with their unit and cost
              // snapshots (lib/commercial/invoice-stock.ts).
              await replaceInvoiceLines(tx, {
                orgId,
                invoiceId: fdId,
                invoiceNumber: target.invoiceNumber,
                userId: user.id,
                lines: items.map((item, index) => ({
                  partId: item.partId,
                  description: item.description,
                  quantity: item.quantity,
                  unitPrice: item.unitPrice,
                  discountAmount: item.discountAmount,
                  taxAmount: lineTaxes[index] ?? 0,
                  lineTotal: item.lineTotal,
                  serials: item.serials,
                })),
              }).catch((error) => {
                if (error instanceof StockRefused || error instanceof MatchRefused) redirect(`/documents/invoices/${fdId}?error=${encodeURIComponent(error.message)}`);
                throw error;
              });
              await syncInvoicePaymentState(tx, { orgId: orgId, invoiceId: fdId, baseCurrency: currency, actorUserId: user.id });
            });
            await auditSeller();
            if (overLimit) {
              await writeSystemAuditEvent({
                orgId, actorUserId: user.id, entityType: "Invoice", entityId: fdId, action: "CREDIT_LIMIT_ALLOWED",
                summary: creditAllowedSummary(overLimit, baseCurrency, `Invoice ${target.invoiceNumber}`),
              });
            }

            revalidatePath("/documents/invoices/" + fdId);
            revalidatePath("/documents/invoices");
          }}
          editInvoiceId={invoice.id}
          editInitialData={editInitialData}
          salesPeople={salesPeople}
          canAllowCredit={user.role === "ADMIN"}
          canRenameCustomer={user.role === "ADMIN" && !customerFixed}
          customerFixed={customerFixed}
          customerNamePlaceholder={clientDisplayName(invoice.client, "Client's name")}
        />
      )}
    </>
  );
}
