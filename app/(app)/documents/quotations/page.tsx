import { costsFor } from "@/lib/inventory/cost-privacy";
import { loadPriceList } from "@/lib/trades/price-list-server";
import { flashError } from "@/lib/flash";
import { StockRefused } from "@/lib/inventory/stock";
import { linkRef } from "@/lib/routing/short-ref";
import { loadSalesPeople } from "@/lib/sales/sales-person";
import { printedCustomerName } from "@/lib/documents/printed-customer";
import Link from "next/link";
import { getCurrentUserRole } from "@/lib/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import type { QuotationStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { formatMoney, normalizeCurrency, parseSupportedCurrencies } from "@/lib/currency";
import { NeedsRateNote } from "@/components/shared/NeedsRateNote";
import { can } from "@/lib/permissions";
import { canOpenPage, ownDocumentsOnly } from "@/lib/nav/page-access";
import { orgDb } from "@/lib/db";
import { RowActionsMenu, MenuActionLink, MenuActionButton, MenuDestructiveRow, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { creditLimitMessage } from "@/lib/commercial/credit-words";
import { quotationOverCredit } from "@/lib/commercial/quotation-credit";
import { ensureInvoiceFromQuotation, quotationCanConvert } from "@/lib/commercial/document-workflow";
import { PlanLimitLine } from "@/components/dashboard/PlanLimitLine";
import { prisma } from "@/lib/prisma";
import { toClientSafe } from "@/lib/prisma";
import { shareQuotationDocument } from "@/lib/notifications/share-document";
import { QuotationPreviewProvider } from "./QuotationPreviewProvider";
import { PreviewButton } from "./PreviewButton";

import { BulkSelectionProvider } from "./BulkSelectionProvider";
import { BulkActionBar } from "./BulkActionBar";
import { RowCheckbox } from "./RowCheckbox";
import { QuotationCreateDialog, QuotationCreateProvider, QuotationNewButton } from "./QuotationCreateDialog";
import { DataTable, TablePagination, type DataTableColumn } from "@/components/ui/DataTable";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { enumLabel } from "@/lib/labels";
import { DocListToolbar } from "../invoices/DocListToolbar";
import { QuoteFollowUpButton, QuoteFollowUpBulkButton, ExpireStaleDraftsButton } from "@/components/documents/QuotationFollowUpForms";
import { canExpireQuotationDrafts, canSendQuoteFollowUps, countQuoteFollowUpTargets, countStaleQuotationDrafts } from "@/lib/commercial/quote-followups";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatEATDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { recordOnUserBranch } from "../branch-access";
import { clientDisplayName } from "@/lib/client-name";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { docNo } from "@/lib/document-number-display";
const QUOTATION_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  SENT: "sky",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED: "slate",
};

export const dynamic = "force-dynamic";

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { user } = await getCurrentUserRole();
  if (!canOpenPage("/documents/quotations", user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");

  const sp = await searchParams;
  const statusFilter = typeof sp.status === "string" ? sp.status.toUpperCase() : "ALL";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Jobs list. Only a view filter: actions keep the person's own limit.
  const branchView = await resolveBranchView(user.orgId, user, typeof sp.branch === "string" ? sp.branch : null);

  const db = orgDb(user.orgId);
  const org = await db.organization.findFirst({ where: { id: user.orgId }, select: { baseCurrency: true, supportedCurrencies: true } });
  const orgCurrency = org?.baseCurrency ?? "UGX";

  // Sales staff and technicians see the quotations they raised; see lib/nav/page-access.
  const mine = ownDocumentsOnly(user) ? { createdById: user.id } : {};
  const where: Prisma.QuotationWhereInput = { orgId: user.orgId, ...branchView.where, ...mine };
  if (statusFilter !== "ALL") where.status = statusFilter as QuotationStatus;
  if (q) {
    where.OR = [
      { quoteNumber: icontains(q) },
      // A quotation raised from a repair is looked for by the job it belongs to
      // at least as often as by its own number. Invoices already search this;
      // quotations did not, so the same search found the invoice and missed the
      // quote that produced it.
      { job: { jobNumber: icontains(q) } },
      { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
    ];
  }

  // KPI band reflects the whole org (all statuses), respecting only the search —
  // so the summary numbers stay stable as you flip the status filter.
  const kpiWhere: Prisma.QuotationWhereInput = { orgId: user.orgId, ...branchView.where, ...mine };
  if (q) kpiWhere.OR = [{ quoteNumber: icontains(q) }, { job: { jobNumber: icontains(q) } }, { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } }];

  const [quotations, totalItems, statusGroups] = await Promise.all([
    db.quotation.findMany({
      where,
      select: {
        id: true,
        quoteNumber: true,
        customerName: true,
        status: true,
        currency: true,
        exchangeRateToBase: true,
        totalAmount: true,
        validUntil: true,
        createdAt: true,
        client: { select: { id: true, fullName: true, organization: true, phone: true, email: true } },
        // A quotation for a lead has no client yet: the lead is who to call.
        lead: { select: { phone: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.quotation.count({ where }),
    db.quotation.groupBy({ by: ["status"], where: kpiWhere, _count: { _all: true }, _sum: { totalAmount: true } }),
  ]);

  const byStatus = Object.fromEntries(statusGroups.map((g) => [g.status, g]));
  const statusCount = (s: string) => byStatus[s]?._count?._all ?? 0;
  const statusValue = (s: string) => byStatus[s]?._sum?.totalAmount ?? 0;
  const openQuoteValue = statusValue("DRAFT") + statusValue("SENT");
  const allStatusesCount = statusGroups.reduce((sum, g) => sum + g._count._all, 0);

  // Restored with the follow-up controls below. The bulk button needs the count
  // of quotes awaiting a reply, which statusCount already has; the expiry
  // button needs stale drafts, which is one indexed count.
  // Each button's number is what its action reaches: the same query, branch,
  // own-documents rule and cap (lib/commercial/quote-followups).
  const bulkScope = { orgId: user.orgId, branchId: branchView.where.branchId ?? null, createdById: ownDocumentsOnly(user) ? user.id : null };
  const [followUpTargets, staleDraftCount] = await Promise.all([
    countQuoteFollowUpTargets(bulkScope),
    countStaleQuotationDrafts(bulkScope),
  ]);
  const followUpTotal = followUpTargets.quotations + followUpTargets.jobs;
  const followUpContext = { returnTo: "/documents/quotations", branch: branchView.picked ?? undefined };

  const rows = quotations.map((q) => {
    // The quotation's own currency: a quote priced in dollars reads in dollars.
    const currency = normalizeCurrency(q.currency, orgCurrency);
    const clientName = printedCustomerName(q.customerName, clientDisplayName(q.client, "—"));
    return {
      id: q.id,
      quoteNumber: q.quoteNumber,
      client: clientName,
      phone: q.client?.phone ?? q.lead?.phone ?? null,
      email: q.client?.email ?? q.lead?.email ?? null,
      status: q.status,
      statusLabel: q.status === "SENT" ? "Pending" : enumLabel(q.status),
      statusBadge: <StatusBadge tone={toneFor(QUOTATION_STATUS_TONES, q.status)}>{q.status === "SENT" ? "Pending" : enumLabel(q.status)}</StatusBadge>,
      amount: formatMoney(q.totalAmount, currency),
      rateNote: <NeedsRateNote row={q} baseCurrency={orgCurrency} />,
      validUntil: q.validUntil ? formatEATDate(q.validUntil) : "—",
      created: q.createdAt ? formatEATDate(q.createdAt) : "—",
    };
  });

  const canCreate = can.createInvoices(user);
  const canDelete = ["ADMIN", "OPS"].includes(user.role);

  async function deleteQuotationAction(formData: FormData) {
    "use server";
    const { user, org } = await requireOrgSession();
    await assertModule(user.orgId, "INVOICING");
    // Re-derived from the live actor, not from canDelete: that closure holds
    // what was true when the page rendered, so a user whose role was withdrawn
    // could still delete from a tab left open.
    if (!["ADMIN", "OPS"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const id = String(formData.get("id") ?? "").trim();
    await db.quotation.delete({ where: { id, ...branchWhere(user) } });
    revalidatePath("/documents/quotations");
    redirect(flash("/documents/quotations", "Quotation deleted"));
  }

  async function convertToInvoiceAction(formData: FormData) {
    "use server";
    // requireOrgSession, not getCurrentUserRole: the latter cannot see
    // org.access, so this action had no way to know the workspace was
    // suspended. Converting a quotation creates an invoice — a financial
    // document — and a permission check alone does not cover the two states
    // that must stop it: a READ_ONLY user, and an organisation whose
    // subscription has lapsed. deleteQuotationAction beside it already guards
    // both; this did not, in all three places the conversion exists.
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!can.createInvoices(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!orgId) redirect("/dashboard");
    const id = String(formData.get("id") ?? "").trim();
    if (!id) redirect("/documents/quotations");
    if (!(await recordOnUserBranch(user, orgId, "quotation", id))) redirect("/documents/quotations");
    // Use the canonical converter: correct tax proportioning, one-invoice-per-job
    // dedup, and it links convertedToInvoiceId to the invoice ID (the old inline
    // version referenced an undefined `orgId` and stored the invoice number).
    const orgRec = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
    const currency = normalizeCurrency(orgRec?.baseCurrency, "UGX");
    const overLimit = await quotationOverCredit({ orgId, quotationId: id, baseCurrency: currency });
    if (overLimit) redirect(flashError(`/documents/quotations/${id}`, creditLimitMessage(overLimit, currency)));
    const invoice = await prisma.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId, quotationId: id, currency, actorId: user.id })).catch((e) => {
      if (e instanceof StockRefused) redirect(flashError(e.code === "SERIALS_NEEDED" ? `/documents/quotations/${id}` : "/documents/quotations", e.message));
      throw e;
    });
    revalidatePath("/documents/quotations");
    if (invoice) {
      revalidatePath("/documents/invoices");
      redirect(flash(`/documents/invoices/${invoice.id}`, "Quotation converted to invoice"));
    }
    redirect("/documents/quotations");
  }

  // Row-menu Send — outbox-logged WhatsApp/email. Replaces the old form POSTs to
  // /api/quotations/[id]/send /whatsapp, which were never real routes (404).
  async function sendQuotationRowShareAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!canOpenPage("/documents/quotations", user)) return;
    // Sending moves the quotation and its lead on: a change (findings 84, 88).
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const quotationId = String(formData.get("quotationId") ?? "").trim();
    const channel = String(formData.get("channel") ?? "") === "email" ? "email" : "whatsapp";
    if (!quotationId) return;
    if (ownDocumentsOnly(user)) {
      const own = await prisma.quotation.findFirst({ where: { id: quotationId, orgId, createdById: user.id }, select: { id: true } });
      if (!own) return;
    }
    if (!(await recordOnUserBranch(user, orgId, "quotation", quotationId))) return;
    await shareQuotationDocument({ orgId, quotationId, channel });
    revalidatePath("/documents/quotations");
  }

  const pageView = paginationView(page, totalItems, pageSize);
  const quotationFilters = { status: statusFilter, q, size: pageSize !== PAGE_SIZE ? pageSize : "", branch: branchView.picked ?? "" };
  const hrefForPage = pageHrefBuilder(`/documents/quotations`, quotationFilters);
  const hrefForSize = sizeHrefBuilder(`/documents/quotations`, quotationFilters);

  const [clients, parts, taxRates, leads, branding] = await Promise.all([
    db.client.findMany({ where: { orgId: user.orgId }, orderBy: { fullName: "asc" }, take: 300, select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, wholesale: true } }),
    db.part.findMany({ where: { orgId: user.orgId, isActive: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, sku: true, name: true, unitCost: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, taxable: true, taxRate: true, qtyOnHand: true } }).then(costsFor(user)),
    db.taxRate.findMany({ where: { orgId: user.orgId, isActive: true, appliesToSales: true }, orderBy: [{ isDefault: "desc" }, { code: "asc" }], select: { id: true, name: true, code: true, rate: true, isDefault: true } }),
    db.lead.findMany({ where: { orgId: user.orgId, ...branchWhere(user), status: { notIn: ["LOST", "STALE"] } }, orderBy: { updatedAt: "desc" }, take: 150, select: { id: true, fullName: true, phone: true, organization: true, interest: true } }),
    getDocumentBrandingSettings(user.orgId),
  ]);

  const defaultTaxRateObj = taxRates.find((rate) => rate.isDefault) ?? null;

  return (
    <QuotationPreviewProvider>
      <QuotationCreateProvider initialOpen={sp.new === "1"}>
      <section className="space-y-4">
        {branchView.showPicker ? (
          <div className="flex justify-end max-sm:justify-stretch">
            <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
          </div>
        ) : branchView.showLimitNote && branchView.branchName ? (
          <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
        ) : null}

        {user.orgId && canCreate ? <PlanLimitLine orgId={user.orgId} kind="documents" seePlans={user.role === "ADMIN"} /> : null}

        <StatCards
          cards={[
            // Summed over every status (search only), as the label says.
            { label: "Quotations", value: allStatusesCount, sub: "all statuses" },
            ...(can.viewTotals(user) ? [{ label: "Open Value", value: formatMoney(openQuoteValue, orgCurrency), sub: "draft + pending", tone: "accent" as const }] : []),
            { label: "Pending", value: statusCount("SENT"), sub: "awaiting reply", tone: statusCount("SENT") > 0 ? "warn" : "neutral" },
            { label: "Accepted", value: statusCount("ACCEPTED"), sub: "won", tone: "good" },
          ]}
        />

        {(() => {
          // For the whole list, so in the bar over it. Only there when there is
          // something to do: these are the one way to reach either action.
          const offerFollowUp = followUpTotal > 0 && canSendQuoteFollowUps(user);
          const offerExpire = staleDraftCount > 0 && canExpireQuotationDrafts(user);
          const listMenu = offerFollowUp || offerExpire ? (
            <RowActionsMenu label="More for this list">
              {offerFollowUp ? (
                <QuoteFollowUpBulkButton quotations={followUpTargets.quotations} jobs={followUpTargets.jobs} context={followUpContext} />
              ) : null}
              {offerExpire ? (
                <ExpireStaleDraftsButton count={staleDraftCount} context={followUpContext} />
              ) : null}
            </RowActionsMenu>
          ) : null;
          const size = pageSize !== PAGE_SIZE ? String(pageSize) : "";
          const href = (status: string, query: string) => {
            const p = new URLSearchParams();
            if (status !== "ALL") p.set("status", status);
            if (query) p.set("q", query);
            if (size) p.set("size", size);
            if (branchView.picked) p.set("branch", branchView.picked);
            const qs = p.toString();
            return qs ? `/documents/quotations?${qs}` : "/documents/quotations";
          };
          const TABS = [
            { key: "ALL", label: "All", count: allStatusesCount },
            { key: "DRAFT", label: "Draft", count: statusCount("DRAFT") },
            { key: "SENT", label: "Pending", count: statusCount("SENT") },
            { key: "ACCEPTED", label: "Accepted", count: statusCount("ACCEPTED") },
            { key: "REJECTED", label: "Rejected", count: statusCount("REJECTED") },
            { key: "EXPIRED", label: "Expired", count: statusCount("EXPIRED") },
          ];
          return (
            <DocListToolbar
              action="/documents/quotations"
              q={q}
              hidden={{ status: statusFilter !== "ALL" ? statusFilter : "", size, branch: branchView.picked ?? "" }}
              clearHref={href(statusFilter, "")}
              label="Search quotations"
              placeholder="Search quote #, customer or job #"
              phonePlaceholder="Search quotations"
              tabs={TABS.map((t) => ({ ...t, href: href(t.key, q), active: statusFilter === t.key }))}
              extra={
                <>
                {can.exportMoney(user) ? <a
                  href={`/api/lists/export?${new URLSearchParams({ type: "quotations", ...(q ? { q } : {}), ...(statusFilter !== "ALL" ? { status: statusFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`}
                  className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="Download the quotations in this list as a spreadsheet file"
                >
                  Export
                </a> : null}
                {listMenu}
                </>
              }
              primary={canCreate ? <QuotationNewButton className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" /> : null}
              phonePrimary={<>{listMenu}{canCreate ? <QuotationNewButton className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" /> : null}</>}
            />
          );
        })()}

      <div>
  <BulkSelectionProvider pageIds={rows.map((r) => r.id)}>
    <BulkActionBar />
    {(() => {
      // Typed off , not . On the invoices page — this file's twin —
      // the actions menu read row.isPaid and row.isVoid, which the row objects
      // never carried, so both guards saw undefined and every invoice offered
      // "Collect Payment" and "View to Void".  is what let that compile.
      type QuotationRow = (typeof rows)[number];
      const columns: DataTableColumn<QuotationRow>[] = [
        { key: "select", header: "", className: "w-8", cell: (row: QuotationRow) => <RowCheckbox quotationId={row.id} /> },
        // Customer first and bold; the quote number quiet under it.
        { key: "client", header: "Customer", className: "min-w-[220px]", cell: (row: QuotationRow) => (
          <div className="min-w-0">
            <Link href={`/documents/quotations/${linkRef(row.quoteNumber, row.id)}`} className="group/link block min-w-0">
              <span className="block truncate font-semibold text-[var(--ink)] group-hover/link:underline">{row.client}</span>
              <span className="mono block truncate whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{docNo(row.quoteNumber)}</span>
            </Link>
            {row.phone ? <PhoneLinks phone={row.phone} /> : null}
          </div>
        )},
        { key: "status", header: "Status", className: "w-[100px]", cell: (row: QuotationRow) => row.statusBadge },
        { key: "amount", header: "Amount", align: "right", className: "w-[120px]", cell: (row: QuotationRow) => <span className="tabular-nums whitespace-nowrap">{row.amount}{row.rateNote}</span> },
        { key: "validUntil", header: "Valid Until", className: "w-[130px]", cell: (row: QuotationRow) => <span className="whitespace-nowrap">{row.validUntil}</span> },
        { key: "created", header: "Created", className: "w-[130px]", cell: (row: QuotationRow) => <span className="whitespace-nowrap">{row.created}</span> },
      ];
      const actions = (row: QuotationRow) => (
        <RowActionsMenu label={`Quotation ${row.quoteNumber}`}>
          <ContactMenuItems phone={row.phone} email={row.email} />
          {row.phone || row.email ? <MenuSection label="This quotation" /> : null}
          <MenuActionLink href={`/documents/quotations/${linkRef(row.quoteNumber, row.id)}`} icon="open">Open</MenuActionLink>
          <PreviewButton quotationId={row.id} />
          <MenuActionLink href={`/documents/quotations/${linkRef(row.quoteNumber, row.id)}?edit=1`} icon="save">Edit</MenuActionLink>
          {/* Quotation PDF is served by the [id] route's GET — there is no /pdf subroute. */}
          <MenuActionLink href={`/api/quotations/${row.id}?download=1`} external icon="download">Download PDF</MenuActionLink>
          {quotationCanConvert(row.status) && (
            <form action={convertToInvoiceAction}>
              <input type="hidden" name="id" value={row.id} />
              <MenuActionButton icon="save" tone="success">Convert to invoice</MenuActionButton>
            </form>
          )}
          <MenuSection label="Send" />
          <form action={sendQuotationRowShareAction}>
            <input type="hidden" name="quotationId" value={row.id} />
            <input type="hidden" name="channel" value="email" />
            <MenuActionButton icon="receipt">Send by email</MenuActionButton>
          </form>
          <form action={sendQuotationRowShareAction}>
            <input type="hidden" name="quotationId" value={row.id} />
            <input type="hidden" name="channel" value="whatsapp" />
            <MenuActionButton icon="whatsapp" tone="success">Send by WhatsApp</MenuActionButton>
          </form>
          {row.status === "SENT" && canSendQuoteFollowUps(user) ? (
            <QuoteFollowUpButton quotationId={row.id} context={followUpContext} compact />
          ) : null}
          <MenuSection label="Danger zone" />
          {canDelete && (
            <MenuDestructiveRow>
              <form action={deleteQuotationAction}>
                <input type="hidden" name="id" value={row.id} />
                <ConfirmSubmitButton
                  message="Delete this quotation? This cannot be undone."
                  confirmLabel="Delete"
                  className="flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left text-sm font-semibold text-red-600 dark:text-red-400"
                >
                  Delete
                </ConfirmSubmitButton>
              </form>
            </MenuDestructiveRow>
          )}
        </RowActionsMenu>
      );
      return (
        <DataTable stickyHeader
          rows={rows}
          getRowKey={(r) => r.id}
          empty="No quotations found."
          columns={columns}
          actions={actions}
          // Phone row: customer and amount, then number, status and date.
          // No checkbox: bulk work is a desktop task.
          renderMobileCard={(row: QuotationRow) => (
            <div className="relative">
              <Link href={`/documents/quotations/${linkRef(row.quoteNumber, row.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{row.client}</p>
                  <p className="shrink-0 text-right text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{row.amount}{row.rateNote}</p>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem]">
                  <p className="truncate text-[var(--ink-muted)]">
                    {docNo(row.quoteNumber)} · {row.validUntil !== "—" ? `valid until ${row.validUntil}` : row.created}
                  </p>
                  <p className={`shrink-0 font-semibold ${
                    row.status === "ACCEPTED" ? "text-emerald-400"
                      : row.status === "REJECTED" ? "text-red-400"
                      : row.status === "SENT" ? "text-amber-400"
                      : "text-[var(--ink-muted)]"
                  }`}>{row.statusLabel}</p>
                </div>
              </Link>
              {/* Outside the row link, so a tap dials instead of opening the quotation. */}
              {row.phone ? (
                <div className="-mt-2 px-4 pb-2 pr-14">
                  <PhoneLinks phone={row.phone} />
                </div>
              ) : null}
              <div className="absolute right-2 top-1/2 -translate-y-1/2">{actions(row)}</div>
            </div>
          )}
        />
      );
    })()}
  </BulkSelectionProvider>
  <TablePagination
    page={pageView.page}
    totalPages={pageView.totalPages}
    rangeStart={pageView.rangeStart}
    rangeEnd={pageView.rangeEnd}
    total={pageView.total}
    unit="quotations"
    hrefForPage={hrefForPage}
    pageSize={pageSize}
    hrefForSize={hrefForSize}
  />
  </div>

      <QuotationCreateDialog
        currency={orgCurrency}
        currencies={parseSupportedCurrencies(org?.supportedCurrencies, orgCurrency)}
        canOverrideDiscount={can.overrideDiscount(user)}
        clients={toClientSafe(clients)}
        leads={toClientSafe(leads)}
        parts={toClientSafe(parts)}
        priceList={await loadPriceList(user.orgId)}
        taxRates={toClientSafe(taxRates)}
        defaultTaxApplicable={branding.vatDefaultApplicable ?? false}
        defaultTaxRate={defaultTaxRateObj?.rate ?? branding.vatRatePercent ?? 0}
        defaultTaxLabel={defaultTaxRateObj?.code ?? branding.vatLabel ?? "Tax"}
        salesPeople={user.orgId && can.createQuotations(user) ? await loadSalesPeople(prisma, user.orgId, user) : []}
        defaultSalesPersonId={user.id}
      />

    </section>
      </QuotationCreateProvider>
    </QuotationPreviewProvider>
  );
}
