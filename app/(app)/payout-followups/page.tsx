// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { redirect } from "next/navigation";
import { Prisma, JobStatus, InvoiceStatus } from "@prisma/client";

import { resolveTechCost } from "@/lib/billing";
import { formatMoneyCompact } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { PAYMENT_METHODS, formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { MenuActionLink, MenuSection, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { enumLabel } from "@/lib/labels";
import { clientDisplayName } from "@/lib/client-name";

import { icontains } from "@/lib/db/search";
import { receiveInvoicePaymentAction } from "./actions";
import { FilterDisclosure, RelatedLinks, ToolbarSearch, UnderlineTabs, filterCtrl, quietLink } from "./toolbar-parts";
type SearchParams = {
  q?: string;
  tech?: string;
  page?: string;
  section?: string;
  bucket?: string;
  sort?: string;
  error?: string;
};

const PAGE_SIZE = 20;
const TERMINAL = ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"] as JobStatus[];
const UNPAID_INV_STATUSES = ["ISSUED"] as InvoiceStatus[];

function buildJobSearch(q?: string): Prisma.JobWhereInput {
  if (!q) return {};
  return {
    OR: [
      { jobNumber: icontains(q) },
      { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
      { assignedTo: { is: { name: icontains(q) } } },
    ],
  };
}

function buildInvoiceSearch(q?: string): Prisma.InvoiceWhereInput {
  if (!q) return {};
  return {
    OR: [
      { invoiceNumber: icontains(q) },
      { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
      { subject: icontains(q) },
    ],
  };
}

function daysOverdue(date: Date | null): number | null {
  if (!date) return null;
  const diff = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  return diff > 0 ? diff : null;
}

export default async function PayoutFollowupsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId, org } = await requireOrgSession();

  const canSeeRepairs = can.approveInvoices(user) || can.reviewExternalBills(user);
  const canSeeInvoices = can.approveInvoices(user);
  // Per-document PDF links only render where the route would let them through.
  const canInvoicePdf = can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);

  if (!canOpenPage("/payout-followups", user)) {
    redirect("/dashboard");
  }

  const filters = await searchParams;
  const page = Math.max(Number(filters.page ?? "1") || 1, 1);
  // Org base currency: documentOwed takes it as the BASE currency.
  const currency = org.baseCurrency;
  const jobSearch = buildJobSearch(filters.q);
  const invSearch = buildInvoiceSearch(filters.q);
  const techFilter = filters.tech ? { assignedToId: filters.tech } : {};
  const sort = filters.sort === "newest" ? "newest" : filters.sort === "highest" ? "highest" : "due";
  const repairOrderBy =
    sort === "newest"
      ? [{ createdAt: "desc" } as const, { updatedAt: "desc" } as const]
      : sort === "highest"
        ? [{ clientBill: "desc" } as const, { updatedAt: "desc" } as const]
        : [{ deliveredAt: "desc" } as const, { completedAt: "desc" } as const, { updatedAt: "desc" } as const];
  const invoiceOrderBy =
    sort === "newest"
      ? [{ issuedAt: "desc" } as const]
      : sort === "highest"
        ? [{ totalAmount: "desc" } as const, { issuedAt: "desc" } as const]
        : [{ dueDate: "asc" } as const, { issuedAt: "desc" } as const];

  // ── Repair collections ────────────────────────────────────────────────────
  const clientWhere: Prisma.JobWhereInput = {
    orgId,
    clientBill: { gt: 0 },
    clientPaid: false,
    status: { in: TERMINAL },
    // Dedup: once a job has a formal invoice it's collected under Invoice
    // Collections, so it doesn't also appear (or double-count) here.
    invoice: { is: null },
    ...jobSearch,
    ...techFilter,
  };

  // ── Invoice receivables ───────────────────────────────────────────────────
  const invoiceWhere: Prisma.InvoiceWhereInput = {
    orgId,
    status: { in: UNPAID_INV_STATUSES },
    ...invSearch,
  };

  const [
    clientRows, clientTotal,
    invoiceRows, invoiceTotal,
    technicians,
    // Summary aggregates (unfiltered for header cards)
    repairSummary,
    invoiceSummary,
    invoiceCreditSummary,
  ] = await Promise.all([
    // Repair client rows
    canSeeRepairs ? prisma.job.findMany({
      where: clientWhere,
      orderBy: repairOrderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, jobNumber: true, status: true, repairPath: true,
        clientBill: true, externalTechFee: true, externalTechBill: true,
        completedAt: true, deliveredAt: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        assignedTo: { select: { id: true, name: true } },
      },
    }) : Promise.resolve([]),
    canSeeRepairs ? prisma.job.count({ where: clientWhere }) : Promise.resolve(0),

    // Invoice rows
    canSeeInvoices ? prisma.invoice.findMany({
      where: invoiceWhere,
      orderBy: invoiceOrderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, invoiceNumber: true, invoiceType: true, subject: true,
        status: true, totalAmount: true, paidAmount: true,
        currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        dueDate: true, issuedAt: true,
        client: { select: { fullName: true, phone: true, organization: true } },
      },
    }) : Promise.resolve([]),
    canSeeInvoices ? prisma.invoice.count({ where: invoiceWhere }) : Promise.resolve(0),

    // Technician filter options
    prisma.user.findMany({
      where: { orgId, role: { in: ["TECHNICIAN_EXTERNAL", "TECHNICIAN_INTERNAL"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),

    // Summary aggregates (unfiltered)
    canSeeRepairs ? prisma.job.aggregate({
      // Mirror clientWhere's dedup so the header total doesn't double-count invoiced jobs.
      where: { orgId, clientBill: { gt: 0 }, clientPaid: false, status: { in: TERMINAL }, invoice: { is: null } },
      _sum: { clientBill: true },
      _count: { id: true },
    }) : Promise.resolve({ _sum: { clientBill: null }, _count: { id: 0 } }),
    canSeeInvoices ? prisma.invoice.aggregate({
      where: { orgId, status: { in: UNPAID_INV_STATUSES } },
      _sum: { totalAmount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve({ _sum: { totalAmount: null, paidAmount: null }, _count: { id: 0 } }),
    // Credit notes reduce what is receivable without being payments.
    canSeeInvoices ? prisma.creditNote.aggregate({
      where: { orgId, invoice: { status: { in: UNPAID_INV_STATUSES } } },
      _sum: { totalAmount: true },
    }) : Promise.resolve({ _sum: { totalAmount: null } }),
  ]);

  // Compute summary values
  const repairReceivable = repairSummary._sum.clientBill ?? 0;
  const invoiceReceivable = Math.max(
    0,
    (invoiceSummary._sum.totalAmount ?? 0) - (invoiceCreditSummary._sum.totalAmount ?? 0) - (invoiceSummary._sum.paidAmount ?? 0),
  );


  // Pagination and links keep the active section + filters (not one-off messages).
  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([k, v]) => k !== "page" && k !== "error" && typeof v === "string" && v.length > 0),
  ) as Record<string, string>;

  // Shell view: only the active section's list renders.
  // Outgoing money lives on the Payables page; this one is collections.
  const sectionTabs = [
    { key: "invoices", label: "Invoice collections", count: invoiceTotal, allowed: canSeeInvoices },
    { key: "repairs", label: "Client payments", count: clientTotal, allowed: canSeeRepairs },
  ].filter((t) => t.allowed);
  const requestedSection = filters.section ?? "";
  const activeTab = sectionTabs.some((t) => t.key === requestedSection) ? requestedSection : (sectionTabs[0]?.key ?? "invoices");
  function tabHref(key: string) {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.sort) p.set("sort", filters.sort);
    p.set("section", key);
    return `/payout-followups?${p.toString()}`;
  }

  // Paginate only the active section (each list has its own row count).
  const activeSectionCount = activeTab === "invoices" ? invoiceTotal : clientTotal;
  // CSV export of the active list, honouring the same search filters.
  const exportHref = (() => {
    const p = new URLSearchParams();
    p.set("section", activeTab);
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.sort) p.set("sort", filters.sort);
    return `/api/payout-followups/export?${p.toString()}`;
  })();
  const pagination = {
    page,
    pageSize: PAGE_SIZE,
    total: activeSectionCount,
    hrefForPage: (n: number) => `/payout-followups?${new URLSearchParams({ ...preserved, section: activeTab, page: String(n) }).toString()}`,
  };
  const clearSearchHref = (() => {
    const p = new URLSearchParams(preserved);
    p.delete("q");
    p.set("section", activeTab);
    return `/payout-followups?${p.toString()}`;
  })();
  // The technician filter only narrows the repairs list.
  const filtersActive = (activeTab === "repairs" && Boolean(filters.tech)) || sort !== "due";

  const totalReceivable = repairReceivable + invoiceReceivable;
  const jobHref = (id: string) => `/jobs/${id}?tab=financials&returnTo=/payout-followups&returnLabel=Collections`;

  const invoiceMenu = (inv: (typeof invoiceRows)[number]) => {
    const balance = documentOwed(inv, currency).doc.owed;
    return (
      <RowActionsMenu label={`Actions for ${inv.invoiceNumber}`}>
        <MenuSection label="Collect a payment" />
        <form action={receiveInvoicePaymentAction} className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
          <input type="hidden" name="invoiceId" value={inv.id} />
          <input name="amount" required type="number" min="0.01" step="0.01" max={balance} defaultValue={String(balance)} placeholder="Amount" aria-label="Amount" className="h-8 w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
          <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
            {PAYMENT_METHODS.map(m => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
          </select>
          <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Collect</SubmitButton>
        </form>
        <MenuSection label="More" />
        <MenuActionLink href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} icon="open">Open invoice</MenuActionLink>
        {canInvoicePdf ? <MenuActionLink href={`/api/invoices/${inv.id}/pdf`} external icon="download">Download invoice</MenuActionLink> : null}
      </RowActionsMenu>
    );
  };

  return (
    <ListPageLayout
      headerNode={
        <>
          <FormErrorBanner message={filters.error} />
          <StatCards
            cards={[
            ...(canSeeInvoices ? [{
              label: "Invoice receivables",
              value: formatMoneyCompact(invoiceReceivable, currency),
              sub: `${invoiceSummary._count.id} invoice${invoiceSummary._count.id !== 1 ? "s" : ""} outstanding`,
            }] : []),
            ...(canSeeRepairs ? [{
              label: "Repair collections",
              value: formatMoneyCompact(repairReceivable, currency),
              sub: `${repairSummary._count.id} job${repairSummary._count.id !== 1 ? "s" : ""} pending`,
            }] : []),
            ]}
          />
          <p className="text-[0.75rem] text-[var(--ink-muted)] lg:hidden">
            {totalReceivable > 0 ? `${formatMoneyCompact(totalReceivable, currency)} to collect` : "Nothing outstanding, all settled"}
          </p>
        </>
      }
    >
      {/* Toolbar: search, filters and export, then the section tabs. */}
      <div className="dc-card">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <ToolbarSearch
            action="/payout-followups"
            q={filters.q}
            hidden={{ section: activeTab, tech: filters.tech, sort: filters.sort }}
            label="Search collections"
            placeholder={activeTab === "repairs" ? "Search client, job # or technician" : "Search client, invoice # or subject"}
          />
          {filters.q ? (
            <Link href={clearSearchHref} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <FilterDisclosure active={filtersActive}>
              <form method="GET" action="/payout-followups" className="space-y-2">
                <input type="hidden" name="section" value={activeTab} />
                {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
                {canSeeRepairs ? (
                  <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                    Technician <span className="font-normal">(client payments)</span>
                    <select name="tech" defaultValue={filters.tech} className={`mt-1 ${filterCtrl}`}>
                      <option value="">All technicians</option>
                      {technicians.map((tech) => (
                        <option key={tech.id} value={tech.id}>{tech.name}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Order
                  <select name="sort" defaultValue={sort} className={`mt-1 ${filterCtrl}`}>
                    <option value="due">Due first</option>
                    <option value="newest">Newest</option>
                    <option value="highest">Highest first</option>
                  </select>
                </label>
                <div className="flex items-center gap-2 pt-1">
                  <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]">Apply</SubmitButton>
                  <Link href={`/payout-followups?section=${activeTab}`} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
                </div>
              </form>
            </FilterDisclosure>
            <a href={exportHref} className={quietLink} title="Download the current list as CSV">Export CSV</a>
          </div>
        </div>
        <div className="mt-2">
          <UnderlineTabs
            label="Collections sections"
            tabs={sectionTabs.map((t) => ({ key: t.key, label: t.label, href: tabHref(t.key), count: t.count, active: t.key === activeTab }))}
          />
        </div>
      </div>

      {/* ── Invoice collections ────────────────────────────────────────────── */}
      {activeTab === "invoices" && canSeeInvoices && (
        <DataTable stickyHeader
          rows={invoiceRows}
          getRowKey={(inv) => inv.id}
          empty={filters.q ? "No invoices match this search." : "No outstanding invoices. All settled."}
          pagination={pagination}
          renderMobileCard={(inv) => {
            const balance = documentOwed(inv, currency).doc.owed;
            const overdueDays = daysOverdue(inv.dueDate);
            return (
              <div className="flex items-center gap-2 px-4 py-3">
                <Link href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--ink)]">{clientDisplayName(inv.client, "—")}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(balance, currency)}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{inv.invoiceNumber}</span>
                    {" · "}
                    {overdueDays != null
                      ? <span className="font-semibold text-red-600 dark:text-red-400">{overdueDays}d overdue</span>
                      : inv.dueDate ? `Due ${formatEATDocDate(new Date(inv.dueDate))}` : "No due date"}
                  </span>
                </Link>
                {invoiceMenu(inv)}
              </div>
            );
          }}
          // Who owes it first; the invoice number is the reference under it.
          columns={[
            {
              key: "client",
              header: "Client",
              cell: (inv) => (
                <Link href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} className="block min-w-0">
                  <span className="block max-w-[14rem] truncate font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{clientDisplayName(inv.client, "—")}</span>
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{inv.invoiceNumber}</span>
                </Link>
              ),
            },
            {
              key: "subject",
              header: "For",
              cell: (inv) => (
                <span className="block min-w-0">
                  <span className="block max-w-[14rem] truncate text-[var(--ink)]">{inv.subject ?? "—"}</span>
                  <span className="block whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{enumLabel(inv.invoiceType)}{inv.client?.phone ? ` · ${inv.client.phone}` : ""}</span>
                </span>
              ),
            },
            {
              key: "balance",
              header: "Balance",
              align: "right",
              cell: (inv) => (
                <span className="block whitespace-nowrap tabular-nums">
                  <span className="block font-semibold text-[var(--ink)]">{formatMoneyCompact(documentOwed(inv, currency).doc.owed, currency)}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">
                    {inv.paidAmount > 0 ? `${formatMoneyCompact(inv.paidAmount, currency)} paid of ${formatMoneyCompact(inv.totalAmount, currency)}` : `of ${formatMoneyCompact(inv.totalAmount, currency)}`}
                  </span>
                </span>
              ),
            },
            {
              key: "due",
              header: "Due",
              cell: (inv) => {
                const overdueDays = daysOverdue(inv.dueDate);
                return (
                  <span className="block whitespace-nowrap">
                    <span className="block text-[var(--ink)]">{inv.dueDate ? formatEATDocDate(new Date(inv.dueDate)) : "No due date"}</span>
                    {overdueDays != null
                      ? <span className="block text-[0.75rem] font-semibold text-red-600 dark:text-red-400">{overdueDays}d overdue</span>
                      : <span className="block text-[0.75rem] text-[var(--ink-muted)]">On time</span>}
                  </span>
                );
              },
            },
          ]}
          actions={(inv) => invoiceMenu(inv)}
        />
      )}

      {/* ── Client payments (repairs without an invoice) ───────────────────── */}
      {activeTab === "repairs" && canSeeRepairs && (
        <DataTable stickyHeader
          rows={clientRows}
          getRowKey={(job) => job.id}
          empty={filters.q || filters.tech ? "No repairs match these filters." : "All repair client payments are settled."}
          pagination={pagination}
          renderMobileCard={(job) => {
            const doneAt = job.deliveredAt ?? job.completedAt;
            return (
              <Link href={jobHref(job.id)} className="block px-4 py-3">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[var(--ink)]">{clientDisplayName(job.client, "—")}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(job.clientBill ?? 0, currency)}</span>
                </span>
                <span className="mt-0.5 block truncate text-[0.75rem] text-[var(--ink-muted)]">
                  <span className="mono">{job.jobNumber}</span>
                  {` · ${job.assignedTo?.name ?? "Unassigned"}`}
                  {doneAt ? ` · ${formatEATDocDate(new Date(doneAt))}` : ""}
                </span>
              </Link>
            );
          }}
          columns={[
            {
              key: "client",
              header: "Client",
              cell: (job) => (
                <Link href={jobHref(job.id)} className="block min-w-0">
                  <span className="block max-w-[14rem] truncate font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{clientDisplayName(job.client, "—")}</span>
                  <span className="block whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{job.jobNumber}</span>{job.client?.phone ? ` · ${job.client.phone}` : ""}
                  </span>
                </Link>
              ),
            },
            {
              key: "assigned",
              header: "Technician",
              cell: (job) => (
                <span className="block whitespace-nowrap">
                  <span className="block text-[var(--ink)]">{job.assignedTo?.name ?? "Unassigned"}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">{job.repairPath === "EXTERNAL" ? "External" : "In-house"}</span>
                </span>
              ),
            },
            {
              key: "repairCost",
              header: "Repair cost",
              align: "right",
              className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
              cell: (job) => {
                const repairCost = resolveTechCost(job.externalTechFee, job.externalTechBill);
                return repairCost > 0 ? formatMoneyCompact(repairCost, currency) : "—";
              },
            },
            {
              key: "clientBill",
              header: "Amount",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
              cell: (job) => formatMoneyCompact(job.clientBill ?? 0, currency),
            },
            {
              key: "doneAt",
              header: "Done",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (job) => {
                const doneAt = job.deliveredAt ?? job.completedAt;
                return doneAt ? formatEATDocDate(new Date(doneAt)) : "—";
              },
            },
          ]}
          actions={(job) => (
            <RowActionsMenu label={`Actions for ${job.jobNumber}`}>
              <MenuActionLink href={jobHref(job.id)} icon="open">Open job</MenuActionLink>
            </RowActionsMenu>
          )}
        />
      )}

      <RelatedLinks
        links={[
          { label: "Payables", href: "/payables" },
          ...(canSeeInvoices ? [{ label: "All invoices", href: "/documents/invoices" }] : []),
          ...(canSeeRepairs ? [{ label: "All jobs", href: "/jobs" }] : []),
          { label: "Accounts", href: "/finance/accounts" },
        ]}
      />
    </ListPageLayout>
  );
}
