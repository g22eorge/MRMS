// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { invoiceDueDate, paymentTermsDaysFor } from "@/lib/finance/invoice-due";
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
import { loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { PAYMENT_METHODS, formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DataTable } from "@/components/ui/DataTable";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MenuActionLink, MenuSection, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { enumLabel } from "@/lib/labels";
import { clientDisplayName } from "@/lib/client-name";

import { icontains } from "@/lib/db/search";
import { peopleForFilter } from "@/lib/users/person-choices";
import { receiveInvoicePaymentAction } from "./actions";
import { DocListToolbar } from "../documents/invoices/DocListToolbar";
import { FilterDisclosure, RelatedLinks, filterCtrl } from "./toolbar-parts";
import { docNo } from "@/lib/document-number-display";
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
  const sw = await loadScreenWords(orgId);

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
  // A staff member with a branch sees that branch's money to collect only
  // (ADR-012): repairs by the job's branch, invoices by the invoice's.
  const branch = branchWhere(user);
  const sort = filters.sort === "newest" ? "newest" : filters.sort === "highest" ? "highest" : "due";
  const repairOrderBy =
    sort === "newest"
      ? [{ receivedAt: "desc" } as const, { updatedAt: "desc" } as const]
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
    ...branch,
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
    ...branch,
    status: { in: UNPAID_INV_STATUSES },
    ...invSearch,
  };

  const [
    clientRows, clientTotal,
    loadedInvoiceRows, invoiceTotal,
    technicians,
    // Summary aggregates (unfiltered for header cards)
    repairSummary,
    invoiceSummary,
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

    // Technician filter options. A removed technician is left out unless
    // the list is already filtered by them (lib/users/person-choices.ts).
    prisma.user.findMany({
      where: { orgId, role: { in: ["TECHNICIAN_EXTERNAL", "TECHNICIAN_INTERNAL"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, deletedAt: true },
    }).then((people) => peopleForFilter(people, filters.tech)),

    // Summary aggregates (unfiltered)
    canSeeRepairs ? prisma.job.aggregate({
      // Mirror clientWhere's dedup so the header total doesn't double-count invoiced jobs.
      where: { orgId, ...branch, clientBill: { gt: 0 }, clientPaid: false, status: { in: TERMINAL }, invoice: { is: null } },
      _sum: { clientBill: true },
      _count: { id: true },
    }) : Promise.resolve({ _sum: { clientBill: null }, _count: { id: 0 } }),
    // Owed on issued invoices by the one rule, in home currency, credit notes
    // taken off (lib/finance/reconciliation.ts).
    canSeeInvoices
      ? loadReceivablesTotal(orgId, currency, branch.branchId).then((r) => ({ owed: r.invoiceBalance, count: r.invoiceCount }))
      : Promise.resolve({ owed: 0, count: 0 }),
  ]);

  // Compute summary values
  const repairReceivable = repairSummary._sum.clientBill ?? 0;
  const invoiceReceivable = invoiceSummary.owed;


  // Pagination and links keep the active section + filters (not one-off messages).
  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([k, v]) => k !== "page" && k !== "error" && typeof v === "string" && v.length > 0),
  ) as Record<string, string>;

  // Shell view: only the active section's list renders.
  // Outgoing money lives on the Payables page; this one is collections.
  // Each invoice's due date by the one rule (AK2a, AL3d): with none of its
  // own, the business's days to pay after issue.
  const paymentTermsDays = await paymentTermsDaysFor(orgId);
  const invoiceRows = loadedInvoiceRows.map((inv) => ({ ...inv, dueDate: invoiceDueDate(inv, paymentTermsDays) }));

  const sectionTabs = [
    { key: "invoices", label: "Unpaid invoices", count: invoiceTotal, allowed: canSeeInvoices },
    { key: "repairs", label: `Unpaid ${sw.works}`, count: clientTotal, allowed: canSeeRepairs },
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
          <input name="amount" required type="number" min="0.01" step="0.01" max={balance} defaultValue={String(balance)} aria-label="Amount" className="h-8 w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
          <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
            {PAYMENT_METHODS.map(m => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
          </select>
          <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Collect</SubmitButton>
        </form>
        <MenuSection label="More" />
        <MenuActionLink href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} icon="open">Open</MenuActionLink>
        {canInvoicePdf ? <MenuActionLink href={`/api/invoices/${inv.id}/pdf?download=1`} external icon="download">Download PDF</MenuActionLink> : null}
      </RowActionsMenu>
    );
  };

  const repairMenu = (job: (typeof clientRows)[number]) => (
    <RowActionsMenu label={`Actions for ${job.jobNumber}`}>
      <MenuActionLink href={jobHref(job.id)} icon="open">Open</MenuActionLink>
    </RowActionsMenu>
  );

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  // Technician and order live behind one quiet Filters button.
  const filterPanel = (
    <FilterDisclosure active={filtersActive}>
      <form method="GET" action="/payout-followups" className="space-y-2">
        <input type="hidden" name="section" value={activeTab} />
        {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
        {canSeeRepairs ? (
          <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
            {sw.Worker} <span className="font-normal">(unpaid {sw.works} only)</span>
            <select name="tech" defaultValue={filters.tech} className={`mt-1 ${filterCtrl}`}>
              <option value="">All {sw.workers}</option>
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
            <option value="newest">Newest first</option>
            <option value="highest">Highest first</option>
          </select>
        </label>
        <div className="flex items-center gap-2 pt-1">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]">Apply</SubmitButton>
          <Link href={`/payout-followups?section=${activeTab}`} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
        </div>
      </form>
    </FilterDisclosure>
  );
  const exportLink = can.exportMoney(user) ? <a href={exportHref} className={quietButton} title="Download this list as a spreadsheet file">Export</a> : null;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={filters.error} />

      <StatCards
        cards={[
          {
            // Not "Owed to you", which Reports uses for invoices alone (AL3e).
            label: "To collect",
            value: formatMoneyCompact(totalReceivable, currency),
            sub: totalReceivable > 0 ? `Invoices and unpaid ${sw.works}` : "All settled",
            muted: totalReceivable === 0,
          },
          ...(canSeeInvoices ? [{
            label: "Unpaid invoices",
            value: formatMoneyCompact(invoiceReceivable, currency),
            sub: `${invoiceSummary.count} invoice${invoiceSummary.count !== 1 ? "s" : ""} not paid yet`,
            muted: invoiceReceivable === 0,
          }] : []),
          ...(canSeeRepairs ? [{
            label: `Unpaid ${sw.works}`,
            value: formatMoneyCompact(repairReceivable, currency),
            sub: `${repairSummary._count.id} finished job${repairSummary._count.id !== 1 ? "s" : ""} with no invoice`,
            muted: repairReceivable === 0,
          }] : []),
        ]}
      />
      <p className="text-[0.75rem] text-[var(--ink-muted)] lg:hidden">
        {totalReceivable > 0 ? `${formatMoneyCompact(totalReceivable, currency)} to collect` : "Nothing to collect, all settled"}
      </p>

      <DocListToolbar
        action="/payout-followups"
        q={filters.q ?? ""}
        hidden={{ section: activeTab, tech: filters.tech ?? "", sort: filters.sort ?? "" }}
        clearHref={clearSearchHref}
        label="Search what is owed to you"
        placeholder={activeTab === "repairs" ? `Search client, job number or ${sw.worker}` : "Search client, invoice number or subject"}
        phonePlaceholder="Search"
        navLabel="Show"
        tabs={sectionTabs.map((t) => ({ key: t.key, label: t.label, href: tabHref(t.key), count: t.count, active: t.key === activeTab }))}
        extra={<>{filterPanel}{exportLink}</>}
        // No Export on a phone: beside the picker it cut its words short (AM5).
        phoneExtra={filterPanel}
      />

      {/* ── Unpaid invoices ────────────────────────────────────────────────── */}
      {activeTab === "invoices" && canSeeInvoices && (
        <DataTable stickyHeader
          rows={invoiceRows}
          getRowKey={(inv) => inv.id}
          empty={filters.q ? "No invoices match this search." : "No unpaid invoices. All settled."}
          pagination={pagination}
          renderMobileCard={(inv) => {
            const balance = documentOwed(inv, currency).doc.owed;
            const overdueDays = daysOverdue(inv.dueDate);
            return (
              <div className="relative">
                <Link href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{clientDisplayName(inv.client, "—")}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(balance, currency)}</p>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                    <p className="truncate text-[var(--ink-muted)]">
                      <span className="mono">{docNo(inv.invoiceNumber)}</span>
                      {inv.dueDate ? `, due ${formatEATDocDate(new Date(inv.dueDate))}` : ", no due date"}
                    </p>
                    {overdueDays != null
                      ? <StatusBadge tone="danger">{overdueDays}d overdue</StatusBadge>
                      : <StatusBadge tone="neutral">On time</StatusBadge>}
                  </div>
                </Link>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{invoiceMenu(inv)}</div>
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
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{docNo(inv.invoiceNumber)}</span>
                </Link>
              ),
            },
            {
              key: "subject",
              header: "What it is for",
              cell: (inv) => (
                <span className="block min-w-0">
                  <span className="block max-w-[14rem] truncate text-[var(--ink)]">{inv.subject ?? "—"}</span>
                  <span className="block whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{inv.invoiceType === "REPAIR" && sw.staged ? "Job" : enumLabel(inv.invoiceType)}{inv.client?.phone ? `, ${inv.client.phone}` : ""}</span>
                </span>
              ),
            },
            {
              key: "balance",
              header: "Still to collect",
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

      {/* ── Unpaid repairs (finished jobs without an invoice) ──────────────── */}
      {activeTab === "repairs" && canSeeRepairs && (
        <DataTable stickyHeader
          rows={clientRows}
          getRowKey={(job) => job.id}
          empty={filters.q || filters.tech ? `No ${sw.works} match these filters.` : `No unpaid ${sw.works}. All settled.`}
          pagination={pagination}
          renderMobileCard={(job) => {
            const doneAt = job.deliveredAt ?? job.completedAt;
            return (
              <div className="relative">
                <Link href={jobHref(job.id)} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{clientDisplayName(job.client, "—")}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(job.clientBill ?? 0, currency)}</p>
                  </div>
                  <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{docNo(job.jobNumber)}</span>
                    {`, ${job.assignedTo?.name ?? "Unassigned"}`}
                    {doneAt ? `, ${formatEATDocDate(new Date(doneAt))}` : ""}
                  </p>
                </Link>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{repairMenu(job)}</div>
              </div>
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
                    <span className="mono">{docNo(job.jobNumber)}</span>{job.client?.phone ? `, ${job.client.phone}` : ""}
                  </span>
                </Link>
              ),
            },
            {
              key: "assigned",
              header: sw.Worker,
              cell: (job) => (
                <span className="block whitespace-nowrap">
                  <span className="block text-[var(--ink)]">{job.assignedTo?.name ?? "Unassigned"}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">{job.repairPath === "EXTERNAL" ? `Outside ${sw.worker}` : "In-house"}</span>
                </span>
              ),
            },
            {
              key: "repairCost",
              header: `${sw.Work} cost`,
              align: "right",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] xl:table-cell",
              cell: (job) => {
                const repairCost = resolveTechCost(job.externalTechFee, job.externalTechBill);
                return repairCost > 0 ? formatMoneyCompact(repairCost, currency) : "—";
              },
            },
            {
              key: "clientBill",
              header: "Still to collect",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
              cell: (job) => formatMoneyCompact(job.clientBill ?? 0, currency),
            },
            {
              key: "doneAt",
              header: "Finished on",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (job) => {
                const doneAt = job.deliveredAt ?? job.completedAt;
                return doneAt ? formatEATDocDate(new Date(doneAt)) : "—";
              },
            },
          ]}
          actions={repairMenu}
        />
      )}

      <RelatedLinks
        links={[
          { label: "What you owe", href: "/payables" },
          ...(canSeeInvoices ? [{ label: "All invoices", href: "/documents/invoices" }] : []),
          ...(canSeeRepairs ? [{ label: "All jobs", href: "/jobs" }] : []),
          { label: "Accounts", href: "/finance/accounts" },
        ].filter((link) => canFollow(link.href, user))}
      />
    </section>
  );
}
