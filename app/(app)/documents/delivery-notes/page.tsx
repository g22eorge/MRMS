// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time — prerendering crashed the build here. Aligns with
// the force-dynamic convention on every other document list page.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { redirect } from "next/navigation";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { DocumentSourcePicker, type SourceGroup } from "@/components/documents/DocumentSourcePicker";
import { revalidatePath } from "next/cache";
import { type DeliveryMethod, Prisma } from "@prisma/client";

import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { createDeliveryNoteFromInvoice } from "@/lib/commercial/delivery-note-from-invoice";
import { findRecentDuplicate } from "@/lib/dedup";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { branchForNewRecord } from "@/lib/branches/scope";
import { requireModule, OrgModule, assertModule, getOrgModules } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { RowActionsMenu, MenuSection, MenuDestructiveRow, MenuActionLink, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DocumentPreviewButton } from "@/components/documents/DocumentPreviewButton";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { dateFilterForDocumentPeriod } from "@/lib/documents/period-filters";
import { formatEATDate, formatEATTime, eatDateKey } from "@/lib/date-eat";
import { shareDeliveryNoteDocument } from "@/lib/notifications/share-document";
import {
  DocumentPageHeader,
  DocumentFilterBar,
  DocumentShareMenuSection,
} from "@/components/documents";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { Disclosure, DisclosureButton, DisclosurePanel } from "@/components/shared/Disclosure";
import { clientDisplayName, saleCustomerName } from "@/lib/client-name";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
const DELIVERY_METHODS: DeliveryMethod[] = ["PICKUP", "DELIVERY", "COURIER"];

export default async function DeliveryNotesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; period?: string; method?: string; page?: string; size?: string; error?: string; branch?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  const canVoid = can.voidInvoices(user);
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const periodFilter = sp.period ?? "all";
  const methodFilter = sp.method ?? "all";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  if (!canOpenPage("/documents/delivery-notes", user)) {
    redirect("/dashboard");
  }
  await requireModule(OrgModule.INVOICING);
  const hasPos = (await getOrgModules(orgId)).has("POS");
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions and the new-note sources keep
  // the person's own limit.
  const branchView = await resolveBranchView(orgId, user, sp.branch);

  async function createDeliveryNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org, session } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const sourceKey = String(formData.get("sourceKey") ?? "").trim();
    const legacyInvoiceId = String(formData.get("invoiceId") ?? "").trim();
    const deliveredByName = String(formData.get("deliveredByName") ?? "").trim();
    const receivedByName = String(formData.get("receivedByName") ?? "").trim();
    const methodRaw = String(formData.get("deliveryMethod") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    if ((!sourceKey && !legacyInvoiceId) || !deliveredByName || !receivedByName) return;

    const [sourceType, sourceId] = sourceKey.includes(":")
      ? sourceKey.split(":", 2)
      : ["invoice", legacyInvoiceId];
    if (!sourceId || !["invoice", "sale"].includes(sourceType)) return;

    const deliveryMethod = DELIVERY_METHODS.includes(methodRaw as DeliveryMethod) ? (methodRaw as DeliveryMethod) : null;

    if (sourceType === "invoice") {
      // Staff limited to a branch deliver that branch's invoices only (ADR-012).
      if (!(await recordOnUserBranch(user, orgId, "invoice", sourceId))) {
        redirect(`/documents/delivery-notes?error=${encodeURIComponent("Invoice not found, or it has been voided.")}`);
      }
      const result = await createDeliveryNoteFromInvoice({
        orgId,
        invoiceId: sourceId,
        actorUserId: user.id,
        deliveredByName,
        receivedByName,
        deliveryMethod,
        note,
      });
      if (!result.ok) {
        redirect(`/documents/delivery-notes?error=${encodeURIComponent(result.error)}`);
      }
    } else {
      const sale = await prisma.sale.findFirst({
        // OPEN is the credit sale: goods out, payment due later. Only a sale
        // whose goods came back (RETURNED) or never happened (VOID) has
        // nothing to deliver.
        where: { id: sourceId, orgId, ...branchWhere(user), status: { in: ["OPEN", "PAID", "PARTIALLY_RETURNED"] } },
        select: {
          id: true,
          saleNumber: true,
          branchId: true,
          items: { select: { id: true, partId: true, description: true, quantity: true } },
        },
      });
      if (!sale) return;

      const items = sale.items.length > 0
        ? sale.items.map((item) => ({
            saleItemId: item.id,
            partId: item.partId,
            description: item.description,
            quantity: Math.max(1, item.quantity),
          }))
        : [{ description: `Sale handover for ${sale.saleNumber}`, quantity: 1 }];

      // Double-submit guard: a delivery note for this sale landed seconds ago.
      const dupDn = await findRecentDuplicate(prisma.deliveryNote, { orgId, saleId: sale.id });
      if (dupDn) { revalidatePath("/documents/delivery-notes"); redirect("/documents/delivery-notes"); }

      const noteRecord = await prisma.$transaction(async (tx) => {
        const deliveryNoteNumber = await nextDocumentNumber(tx, "DN", "deliveryNote", orgId);
        // The delivery note goes on its sale's branch (ADR-012).
        const branchId = await branchForNewRecord(tx, orgId, null, sale.branchId);
        return tx.deliveryNote.create({
          data: {
            orgId,
            branchId,
            saleId: sale.id,
            deliveryNoteNumber,
            deliveryMethod,
            deliveredByName,
            receivedByName,
            note: note || null,
            createdById: session.user.id,
            items: { create: items },
          },
        });
      });
      await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "DeliveryNote", entityId: noteRecord.id, action: "DELIVERY_NOTE_CREATED", summary: `${noteRecord.deliveryNoteNumber} generated from ${sale.saleNumber}` });
    }

    revalidatePath("/documents/delivery-notes");
    revalidatePath("/documents/invoices");
    redirect(flash("/documents/delivery-notes", "Delivery note created"));
  }

  async function updateDeliveryNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!(can.viewFinancials(user) || ["ADMIN", "OPS"].includes(user.role))) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const deliveryNoteId = String(formData.get("deliveryNoteId") ?? "").trim();
    const deliveredByName = String(formData.get("deliveredByName") ?? "").trim();
    const receivedByName = String(formData.get("receivedByName") ?? "").trim();
    const receivedBySignatureText = String(formData.get("receivedBySignatureText") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim();
    const methodRaw = String(formData.get("deliveryMethod") ?? "").trim();
    const deliveredAtRaw = String(formData.get("deliveredAt") ?? "").trim();
    if (!deliveryNoteId || !deliveredByName || !receivedByName) return;

    const deliveryMethod = DELIVERY_METHODS.includes(methodRaw as DeliveryMethod) ? (methodRaw as DeliveryMethod) : null;
    await prisma.deliveryNote.updateMany({
      where: { id: deliveryNoteId, orgId, ...branchWhere(user) },
      data: {
        deliveredByName,
        receivedByName,
        receivedBySignatureText: receivedBySignatureText || null,
        deliveryMethod,
        note: note || null,
        ...(deliveredAtRaw ? { deliveredAt: new Date(deliveredAtRaw) } : {}),
      },
    });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "DeliveryNote", entityId: deliveryNoteId, action: "DELIVERY_NOTE_UPDATED", summary: "Delivery note updated" });

    revalidatePath("/documents/delivery-notes");
    redirect(flash("/documents/delivery-notes", "Delivery note updated"));
  }

  async function deleteDeliveryNoteAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    // Numbered delivery records are append-only history: voidInvoices grant only.
    if (!can.voidInvoices(user)) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const deliveryNoteId = String(formData.get("deliveryNoteId") ?? "").trim();
    if (!deliveryNoteId) return;

    const deleted = await prisma.deliveryNote.deleteMany({ where: { id: deliveryNoteId, orgId, ...branchWhere(user) } });
    if (deleted.count === 0) return;
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "DeliveryNote", entityId: deliveryNoteId, action: "DELIVERY_NOTE_DELETED", summary: "Delivery note deleted" });
    revalidatePath("/documents/delivery-notes");
    redirect(flash("/documents/delivery-notes", "Delivery note deleted"));
  }

  async function shareDeliveryNoteWhatsAppAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/delivery-notes", user)) return;

    const deliveryNoteId = String(formData.get("deliveryNoteId") ?? "").trim();
    if (!deliveryNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "deliveryNote", deliveryNoteId))) return;
    await shareDeliveryNoteDocument({ orgId, deliveryNoteId, channel: "whatsapp" });
    revalidatePath("/documents/delivery-notes");
    redirect(flash("/documents/delivery-notes", "Saved"));
  }

  async function shareDeliveryNoteEmailAction(formData: FormData) {
    "use server";
    const { user, orgId, org: sendOrg } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: sendOrg.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!canOpenPage("/documents/delivery-notes", user)) return;

    const deliveryNoteId = String(formData.get("deliveryNoteId") ?? "").trim();
    if (!deliveryNoteId) return;
    if (!(await recordOnUserBranch(user, orgId, "deliveryNote", deliveryNoteId))) return;
    await shareDeliveryNoteDocument({ orgId, deliveryNoteId, channel: "email" });
    revalidatePath("/documents/delivery-notes");
    redirect(flash("/documents/delivery-notes", "Saved"));
  }

  type DeliveryNoteRow = {
    id: string;
    deliveryNoteNumber: string;
    deliveredAt: Date;
    deliveryMethod: DeliveryMethod | null;
    deliveredByName: string;
    receivedByName: string;
    receivedBySignatureText: string | null;
    note: string | null;
    sale: { id: string; saleNumber: string; invoiceNumber: string | null; client: { fullName: string; phone: string | null; email: string | null; organization: string | null } | null } | null;
    invoice?: { id: string; invoiceNumber: string; client: { fullName: string; phone: string | null; email: string | null; organization: string | null } | null; job: { id: string; jobNumber: string; client: { fullName: string; phone: string | null; email: string | null; organization: string | null } } | null } | null;
  };

  const now = new Date();
  const tz = org.timezone;
  const monthStartDate = startOfMonthIn(now, tz);
  const periodRange = dateFilterForDocumentPeriod(periodFilter, now, tz);

  // Method + period + search run in SQL so the list isn't capped at the first 100
  // rows (which silently hid older notes and made pagination lie past 100).
  const commonWhere: Prisma.DeliveryNoteWhereInput = { orgId, ...branchView.where };
  if (methodFilter !== "all") commonWhere.deliveryMethod = methodFilter as DeliveryMethod;
  if (periodRange) commonWhere.deliveredAt = periodRange;

  const searchOrPrimary: Prisma.DeliveryNoteWhereInput[] | undefined = q
    ? [
        { deliveryNoteNumber: icontains(q) },
        { invoice: { is: { invoiceNumber: icontains(q) } } },
        { invoice: { is: { client: { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } } },
        { sale: { is: { saleNumber: icontains(q) } } },
        { sale: { is: { client: { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } } },
      ]
    : undefined;
  // Legacy deployments whose Prisma client predates DeliveryNote.invoice can't
  // filter on that relation — drop the invoice clauses for the fallback path.
  const searchOrFallback: Prisma.DeliveryNoteWhereInput[] | undefined = q
    ? [
        { deliveryNoteNumber: icontains(q) },
        { sale: { is: { saleNumber: icontains(q) } } },
        { sale: { is: { client: { is: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } } } },
      ]
    : undefined;

  const wherePrimary: Prisma.DeliveryNoteWhereInput = searchOrPrimary ? { ...commonWhere, OR: searchOrPrimary } : commonWhere;
  const whereFallback: Prisma.DeliveryNoteWhereInput = searchOrFallback ? { ...commonWhere, OR: searchOrFallback } : commonWhere;

  let notes: DeliveryNoteRow[] = [];
  let filteredCount = 0;
  let pageView = paginationView(page, 0, pageSize);
  try {
    filteredCount = await prisma.deliveryNote.count({ where: wherePrimary });
    pageView = paginationView(page, filteredCount, pageSize);
    notes = await prisma.deliveryNote.findMany({
      where: wherePrimary,
      orderBy: { deliveredAt: "desc" },
      skip: pageView.skip,
      take: pageView.take,
      select: {
        id: true,
        deliveryNoteNumber: true,
        deliveredAt: true,
        deliveryMethod: true,
        deliveredByName: true,
        receivedByName: true,
        receivedBySignatureText: true,
        note: true,
        sale: {
          select: {
            id: true,
            saleNumber: true,
            invoiceNumber: true,
            client: { select: { fullName: true, phone: true, email: true, organization: true } },
          },
        },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            client: { select: { fullName: true, phone: true, email: true, organization: true } },
            job: { select: { id: true, jobNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
          },
        },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("Unknown field `invoice`")) throw err;
    // Keep legacy deployments readable until their generated Prisma client includes DeliveryNote.invoice.
    filteredCount = await prisma.deliveryNote.count({ where: whereFallback });
    pageView = paginationView(page, filteredCount, pageSize);
    notes = await prisma.deliveryNote.findMany({
      where: whereFallback,
      orderBy: { deliveredAt: "desc" },
      skip: pageView.skip,
      take: pageView.take,
      select: {
        id: true,
        deliveryNoteNumber: true,
        deliveredAt: true,
        deliveryMethod: true,
        deliveredByName: true,
        receivedByName: true,
        receivedBySignatureText: true,
        note: true,
        sale: {
          select: {
            id: true,
            saleNumber: true,
            invoiceNumber: true,
            client: { select: { fullName: true, phone: true, email: true, organization: true } },
          },
        },
      },
    });
  }

  // KPIs are whole-dataset aggregates, independent of the current page/filters.
  const [totalNotes, thisMonth, distinctInvoiceSources, distinctSaleSources] = await Promise.all([
    prisma.deliveryNote.count({ where: { orgId, ...branchView.where } }).catch(() => 0),
    prisma.deliveryNote.count({ where: { orgId, ...branchView.where, deliveredAt: { gte: monthStartDate } } }).catch(() => 0),
    prisma.deliveryNote.findMany({ where: { orgId, ...branchView.where, invoiceId: { not: null } }, distinct: ["invoiceId"], select: { invoiceId: true } }).catch(() => [] as { invoiceId: string | null }[]),
    prisma.deliveryNote.findMany({ where: { orgId, ...branchView.where, saleId: { not: null } }, distinct: ["saleId"], select: { saleId: true } }).catch(() => [] as { saleId: string | null }[]),
  ]);
  const uniqueSources = distinctInvoiceSources.length + distinctSaleSources.length;
  const pageRows = notes;
  const deliveryNotesHrefFilters = {
    q,
    period: periodFilter !== "all" ? periodFilter : "",
    method: methodFilter !== "all" ? methodFilter : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const deliveryNotesHref = pageHrefBuilder("/documents/delivery-notes", deliveryNotesHrefFilters);
  const deliveryNotesHrefSize = sizeHrefBuilder("/documents/delivery-notes", deliveryNotesHrefFilters);
  const [invoiceOptions, saleOptions] = await Promise.all([
    prisma.invoice.findMany({
      where: { orgId, ...branchWhere(user), status: { not: "VOID" } },
      orderBy: { issuedAt: "desc" },
      take: 80,
      select: { id: true, invoiceNumber: true, totalAmount: true, currency: true, paidAmount: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, job: { select: { jobNumber: true, client: { select: { fullName: true, phone: true, organization: true } } } }, client: { select: { fullName: true, phone: true, organization: true } } },
    }),
    prisma.sale.findMany({
      where: { orgId, ...branchWhere(user), status: { in: ["OPEN", "PAID", "PARTIALLY_RETURNED"] } },
      orderBy: { createdAt: "desc" },
      take: 80,
      select: { id: true, saleNumber: true, name: true, totalAmount: true, currency: true, client: { select: { fullName: true, phone: true, organization: true } } },
    }).catch(() => []),
  ]);
  const hasDeliverySources = invoiceOptions.length > 0 || saleOptions.length > 0;

  // Lead with the customer. A job-linked invoice used to be labelled with its
  // JOB number and nothing else, so the name being searched for was not even on
  // screen. `search` carries the phone and job number too, so any of them find
  // the row.
  const deliverySourceGroups: SourceGroup[] = [
    {
      label: "Invoices",
      options: invoiceOptions.map((invoice) => {
        const who = clientDisplayName(invoice.client ?? invoice.job?.client, "No customer");
        const phone = invoice.client?.phone ?? invoice.job?.client?.phone ?? "";
        const currency = normalizeCurrency(invoice.currency, org.baseCurrency);
        const outstanding = documentOwed(invoice, org.baseCurrency).doc.owed;
        // Unpaid invoices belong in this list — goods go out on credit — but
        // whoever is releasing them should see the balance while choosing,
        // not discover it later.
        const settlement = outstanding > 0
          ? `${formatMoney(outstanding, currency)} outstanding`
          : "paid";
        return {
          value: `invoice:${invoice.id}`,
          label: `${who} — ${invoice.invoiceNumber}`,
          hint: [invoice.job?.jobNumber, formatMoney(invoice.totalAmount, currency), settlement]
            .filter(Boolean)
            .join(" · "),
          search: [who, phone, invoice.invoiceNumber, invoice.job?.jobNumber].filter(Boolean).join(" "),
        };
      }),
    },
    {
      label: "Sales",
      options: saleOptions.map((sale) => {
        const who = saleCustomerName(sale, "Walk-in");
        return {
          value: `sale:${sale.id}`,
          label: `${who} — ${sale.saleNumber}`,
          hint: formatMoney(sale.totalAmount, normalizeCurrency(sale.currency, org.baseCurrency)),
          search: [who, sale.client?.phone, sale.saleNumber].filter(Boolean).join(" "),
        };
      }),
    },
  ].filter((g) => g.options.length > 0);

  // Who received it: the repair's client, the invoice's, or the sale's.
  const noteContact = (n: (typeof pageRows)[number]) => {
    const client = n.invoice?.job?.client ?? n.invoice?.client ?? n.sale?.client ?? null;
    return { phone: client?.phone ?? null, email: client?.email ?? null };
  };

  return (
    <Disclosure>
    <section className="space-y-4">
      <FormErrorBanner message={sp.error} />
      <DocumentPageHeader
        action={
          <DisclosureButton
            label="Create Delivery Note"
            openLabel="Cancel"
            className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem]"
          />
        }
        kpis={[
          { label: "Total Notes", value: totalNotes, sub: "all time" },
          { label: "This Month", value: thisMonth, sub: "delivered", accent: true },
          { label: "Unique Sources", value: uniqueSources, sub: "invoices & sales" },
          { label: "Filtered", value: filteredCount, sub: "matching filters" },
        ]}
      />

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      <DisclosurePanel>
      {hasDeliverySources ? (
        <div id="create-delivery-note" className="rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5 text-[0.75rem] font-semibold text-[var(--ink)]">
            Create Delivery Note from an invoice or sale
          </div>
          <form action={createDeliveryNoteAction} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <DocumentSourcePicker
                name="sourceKey"
                required
                groups={deliverySourceGroups}
                placeholder="Search invoices and sales by customer, number or job…"
                emptyLabel="No invoice or sale matches that"
              />
            </div>
            <input aria-label="Delivered by" name="deliveredByName" required placeholder="Delivered by" className="h-9 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm" />
            <input aria-label="Received by" name="receivedByName" required placeholder="Received by" className="h-9 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm" />
            <select aria-label="Delivery method" name="deliveryMethod" defaultValue="" className="h-9 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm">
              <option value="">No method</option>
              {DELIVERY_METHODS.map((method) => <option key={method} value={method}>{method.replaceAll("_", " ")}</option>)}
            </select>
            <input aria-label="Note" name="note" placeholder="Optional note" className="h-9 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm" />
            <SubmitButton bare pendingLabel="Creating…" className="btn-premium h-9 rounded-lg px-5 text-sm font-semibold disabled:opacity-60">Create Delivery Note</SubmitButton>
          </form>
        </div>
      ) : (
        <div id="create-delivery-note" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3">
          <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">No invoices or sales are available for delivery notes yet.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/documents/invoices?create=1#create-invoice" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Create invoice</Link>
            {hasPos ? <Link href="/pos" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Open POS</Link> : null}
          </div>
        </div>
      )}
      </DisclosurePanel>

      <DocumentFilterBar
        basePath="/documents/delivery-notes"
        q={q}
        period={periodFilter}
        extraQuery={{ method: methodFilter }}
        keepQuery={{ branch: branchView.picked ?? "" }}
        searchPlaceholder="Search note #, client…"
      >
        <div className="flex gap-1">
          {(["all", "PICKUP", "DELIVERY", "COURIER"] as const).map((m) => (
            <Link
              key={m}
              href={`/documents/delivery-notes?period=${periodFilter}&method=${m}${q ? `&q=${encodeURIComponent(q)}` : ""}${branchQuery(branchView)}`}
              className={`rounded-full border px-3 py-1.5 text-[0.75rem] font-semibold transition ${
                methodFilter === m
                  ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-muted)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
              }`}
            >
              {m === "all" ? "All methods" : m.charAt(0) + m.slice(1).toLowerCase()}
            </Link>
          ))}
        </div>
        <a
          href={`/api/lists/export?${new URLSearchParams({ type: "delivery-notes", method: methodFilter, ...(q ? { q } : {}), ...(periodFilter !== "all" ? { period: periodFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`}
          className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
          title="Download the delivery notes in this list as a spreadsheet file"
        >
          Export
        </a>
      </DocumentFilterBar>

      <DataTable stickyHeader
        className="doc-list"
        rows={pageRows}
        getRowKey={(n) => n.id}
        empty="No delivery notes yet. Create one from an invoice or sale."
        columns={[
          {
            key: "note",
            header: "Delivery Note",
            cell: (n) => (
              <>
                <p className="mono font-bold text-[var(--ink)]">{n.deliveryNoteNumber}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{n.deliveredByName} → {n.receivedByName}</p>
                {/* Client + source visible on mobile (those columns hidden at md/lg) */}
                <p className="mt-0.5 font-medium text-[var(--ink)] lg:hidden">
                  {clientDisplayName(n.invoice?.job?.client ?? n.invoice?.client ?? n.sale?.client, "")}
                </p>
                {noteContact(n).phone ? (
                  <div className="lg:hidden"><PhoneLinks phone={noteContact(n).phone} /></div>
                ) : null}
              </>
            ),
          },
          {
            key: "source",
            header: "Source",
            headerClassName: "hidden md:table-cell",
            className: "hidden md:table-cell",
            cell: (n) =>
              n.invoice ? (
                <Link className="mono font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]" href={n.invoice.job ? `/jobs/${linkRef(n.invoice.job.jobNumber, n.invoice.job.id)}` : "/documents/invoices"}>
                  {n.invoice.invoiceNumber}{n.invoice.job ? ` / ${n.invoice.job.jobNumber}` : ""}
                </Link>
              ) : n.sale ? (
                <Link className="mono font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]" href={`/pos/${linkRef(n.sale.saleNumber, n.sale.id)}`}>
                  {n.sale.invoiceNumber ?? n.sale.saleNumber}
                </Link>
              ) : "-",
          },
          {
            key: "client",
            header: "Client",
            headerClassName: "hidden lg:table-cell",
            className: "hidden text-[var(--ink-muted)] lg:table-cell",
            cell: (n) => (
              <>
                <p>{clientDisplayName(n.invoice?.job?.client ?? n.invoice?.client ?? n.sale?.client, "-")}</p>
                {noteContact(n).phone ? <PhoneLinks phone={noteContact(n).phone} /> : null}
              </>
            ),
          },
          {
            key: "delivered",
            header: "Delivered",
            className: "text-[var(--ink-muted)]",
            cell: (n) => (
              <>
                {formatEATDate(n.deliveredAt)}<br /><span className="text-[0.75rem]">{formatEATTime(n.deliveredAt)}</span>
              </>
            ),
          },
          {
            key: "method",
            header: "Method",
            headerClassName: "hidden lg:table-cell",
            className: "hidden lg:table-cell",
            cell: (n) =>
              n.deliveryMethod ? (
                <span className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-0.5 font-semibold text-[var(--ink-muted)]">
                  {n.deliveryMethod.replaceAll("_", " ")}
                </span>
              ) : "-",
          },
        ]}
        actions={(n) => {
          const { phone: recipientPhone, email: recipientEmail } = noteContact(n);
          return (
            <>
              <RowActionsMenu label="Delivery note actions">
                <ContactMenuItems phone={recipientPhone} email={recipientEmail} />
                {recipientPhone || recipientEmail ? <MenuSection label="This delivery note" /> : null}
                <div className="py-1 text-left">
                  <MenuActionLink href={`/documents/delivery-notes/${linkRef(n.deliveryNoteNumber, n.id)}`} icon="open">Open delivery note</MenuActionLink>
                  {n.invoice?.job || n.sale ? (
                    <MenuActionLink href={n.invoice?.job ? `/jobs/${linkRef(n.invoice.job.jobNumber, n.invoice.job.id)}` : n.sale ? `/pos/${linkRef(n.sale.saleNumber, n.sale.id)}` : "/documents/delivery-notes"} icon="job">{n.invoice?.job ? "Open the job" : "Open the sale"}</MenuActionLink>
                  ) : null}
                  <DocumentPreviewButton pdfUrl={`/api/delivery-notes/${n.id}`} title={`Delivery note ${n.deliveryNoteNumber}`} />
                  <MenuActionLink href={`/api/delivery-notes/${n.id}?download=1`} external icon="delivery" tone="accent">
                    Download PDF
                  </MenuActionLink>
                </div>
                <DocumentShareMenuSection
                  hiddenFieldName="deliveryNoteId"
                  hiddenFieldValue={n.id}
                  recipientPhone={recipientPhone}
                  recipientEmail={recipientEmail}
                  whatsAppAction={shareDeliveryNoteWhatsAppAction}
                  emailAction={shareDeliveryNoteEmailAction}
                  emailLabel="Email delivery note"
                  pdfHref={`/api/delivery-notes/${n.id}`}
                />
                <MenuSection label="Edit Delivery Note" />
                <form action={updateDeliveryNoteAction} className="space-y-2 p-3">
                  <input type="hidden" name="deliveryNoteId" value={n.id} />
                  <label className="block text-[0.625rem] font-bold text-[var(--ink-muted)]">Delivery date
                    <input name="deliveredAt" type="date" defaultValue={eatDateKey(new Date(n.deliveredAt))} className="mt-0.5 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
                  </label>
                  <input aria-label="Delivered by" name="deliveredByName" defaultValue={n.deliveredByName} placeholder="Delivered by" className="w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
                  <input aria-label="Received by" name="receivedByName" defaultValue={n.receivedByName} placeholder="Received by" className="w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
                  <input name="receivedBySignatureText" defaultValue={n.receivedBySignatureText ?? ""} placeholder="Signature text" className="w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
                  <select aria-label="Delivery method" name="deliveryMethod" defaultValue={n.deliveryMethod ?? ""} className="w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50">
                    <option value="">No method</option>
                    {DELIVERY_METHODS.map((m) => <option key={m} value={m}>{m.replaceAll("_", " ")}</option>)}
                  </select>
                  <textarea name="note" defaultValue={n.note ?? ""} placeholder="Note" className="min-h-14 w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 outline-none focus:border-[var(--accent)]/50" />
                  <MenuActionButton icon="save" tone="accent" className="bg-[var(--accent)]/8">Save delivery note</MenuActionButton>
                </form>
                {canVoid ? (
                  <MenuDestructiveRow>
                    <form action={deleteDeliveryNoteAction}>
                      <input type="hidden" name="deliveryNoteId" value={n.id} />
                      <ConfirmSubmitButton message="Delete this delivery note? This cannot be undone." className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left font-semibold text-red-600 transition hover:bg-red-500/10 hover:text-red-700">Delete delivery note</ConfirmSubmitButton>
                    </form>
                  </MenuDestructiveRow>
                ) : null}
              </RowActionsMenu>
            </>
          );
        }}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="delivery notes"
        hrefForPage={deliveryNotesHref}
          pageSize={pageSize}
          hrefForSize={deliveryNotesHrefSize}
      />
    </section>
    </Disclosure>
  );
}
