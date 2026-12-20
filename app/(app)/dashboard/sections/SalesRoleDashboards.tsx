import { loadOrgZone } from "@/lib/org-zone";
import Link from "next/link";

import { StickyKpiRow } from "@/components/mobile/StickyKpiRow";
import { formatMoney } from "@/lib/currency";
import { loadOrgBaseCurrency, type BranchScope } from "./data";
import { monthRangeFromDate } from "@/lib/date-ranges";
import { routeLabel } from "@/lib/nav/registry";
import { loadMoneyReceived } from "@/lib/finance/staff-revenue";
import { prisma } from "@/lib/prisma";

import { DashboardHero } from "./shared";
import { readFailed } from "@/lib/read-failed";

export async function SalesManagerDashboard({ orgId, branch = {} }: { orgId: string | null; branch?: BranchScope }) {
  const currency = await loadOrgBaseCurrency(orgId);
  const now = new Date();
  const { start: monthStart, end: monthEnd } = monthRangeFromDate(now, await loadOrgZone(orgId));
  const orgFilter = orgId ? { orgId } : {};

  const [leadsOpen, leadsWon, quotationsPending, salesThisMonthAgg] = await Promise.all([
    prisma.lead.count({
      where: { ...orgFilter, ...branch, status: { in: ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"] } },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.lead.count({ where: { ...orgFilter, ...branch, status: "WON" } }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.quotation.count({
      where: { ...orgFilter, ...branch, status: { in: ["DRAFT", "SENT"] } },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    // Money received this month, less refunds (owner 2026-12-08).
    orgId
      ? loadMoneyReceived({ orgId, baseCurrency: currency, range: { start: monthStart, end: monthEnd }, branchId: branch.branchId }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", null))
      : Promise.resolve(null),
  ]);

  const salesThisMonth = salesThisMonthAgg?.total ?? 0;

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Sales Command Centre"
        summary="Leads, quotations and revenue against target."
        primaryHref="/sales"
        primaryLabel={routeLabel("/sales")}
        secondaryHref="/targets"
        secondaryLabel={routeLabel("/targets")}
      />

      <StickyKpiRow
        items={[
          { label: "Open Leads", value: String(leadsOpen), href: "/sales", tone: "brand" },
          { label: "Won", value: String(leadsWon), href: "/sales?tab=leads&status=WON", tone: "success" },
          { label: "Quotes Pending", value: String(quotationsPending), href: "/sales?tab=quotations", tone: "warning" },
          { label: "Revenue", value: formatMoney(salesThisMonth, currency), href: "/reports" },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <Link href="/sales" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Open Leads</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{leadsOpen}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View pipeline →</p>
        </Link>
        <Link href="/sales?tab=leads&status=WON" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Won Leads</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{leadsWon}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View won leads →</p>
        </Link>
        <Link href="/sales?tab=quotations" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Quotations Pending</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{quotationsPending}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Review quotations →</p>
        </Link>
        <div className="dc-card px-3 py-2.5 sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Revenue This Month</p>
          <p className="mt-1 text-xl font-semibold text-[var(--ink)]">{formatMoney(salesThisMonth, currency)}</p>
          <p className="mt-2 text-xs text-[var(--ink-muted)]">Money received, less refunds</p>
        </div>
      </div>
    </div>
  );
}

export async function SalesCorporateDashboard({ userId, orgId, branch = {} }: { userId: string; orgId: string | null; branch?: BranchScope }) {
  const orgFilter = orgId ? { orgId } : {};
  const myLeadAccess = { OR: [{ assignedToId: userId }, { createdById: userId }] };
  const [myQuotationsDraft, myQuotationsSent, myLeads, openInvoices] = await Promise.all([
    prisma.quotation.count({
      where: { ...orgFilter, ...branch, createdById: userId, status: "DRAFT" },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.quotation.count({
      where: { ...orgFilter, ...branch, createdById: userId, status: "SENT" },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.lead.count({
      where: {
        ...orgFilter,
        ...branch,
        ...myLeadAccess,
        status: { in: ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"] },
      },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.invoice.count({
      where: { ...orgFilter, ...branch, status: { in: ["DRAFT", "ISSUED"] } },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
  ]);

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Corporate Sales"
        summary="Corporate accounts, quotation approvals and leads."
        primaryHref="/sales"
        primaryLabel={routeLabel("/sales")}
        secondaryHref="/sales/quotations/new"
        secondaryLabel="New quotation"
      />

      <StickyKpiRow
        items={[
          { label: "Draft Quotes", value: String(myQuotationsDraft), href: "/sales?tab=quotations", tone: "warning" },
          { label: "Sent Quotes", value: String(myQuotationsSent), href: "/sales?tab=quotations", tone: "brand" },
          { label: "My Leads", value: String(myLeads), href: "/sales", tone: "success" },
          { label: "Open Invoices", value: String(openInvoices), href: "/documents/invoices", tone: "warning" },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-4">
        <Link href="/sales?tab=quotations" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Draft Quotations</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{myQuotationsDraft}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Open drafts →</p>
        </Link>
        <Link href="/sales?tab=quotations" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Sent Quotations</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{myQuotationsSent}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Track sent →</p>
        </Link>
        <Link href="/sales" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Active Leads</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{myLeads}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View my leads →</p>
        </Link>
        <Link href="/documents/invoices" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Open Invoices</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{openInvoices}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Open invoices →</p>
        </Link>
      </div>
    </div>
  );
}

export async function SalesRetailDashboard({ userId, orgId, branch = {} }: { userId: string; orgId: string | null; branch?: BranchScope }) {
  const orgFilter = orgId ? { orgId } : {};
  const myLeadAccess = { OR: [{ assignedToId: userId }, { createdById: userId }] };
  const [myLeads, myQuotations, posOpen] = await Promise.all([
    prisma.lead.count({
      where: {
        ...orgFilter,
        ...branch,
        ...myLeadAccess,
        status: { notIn: ["WON", "LOST", "STALE"] },
      },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.quotation.count({
      where: {
        ...orgFilter,
        ...branch,
        createdById: userId,
        status: { in: ["DRAFT", "SENT"] },
      },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
    prisma.sale.count({
      where: { ...orgFilter, ...branch, createdById: userId, status: "OPEN" },
    }).catch(readFailed("(app)/dashboard/sections/SalesRoleDashboards.tsx", 0)),
  ]);

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Retail Sales Desk"
        summary="Your leads, quotations and open sales."
        primaryHref="/sales"
        primaryLabel={routeLabel("/sales")}
        secondaryHref="/pos"
        secondaryLabel={routeLabel("/pos")}
      />

      <StickyKpiRow
        items={[
          { label: "My Leads", value: String(myLeads), href: "/sales", tone: "brand" },
          { label: "Quotations", value: String(myQuotations), href: "/sales?tab=quotations", tone: "warning" },
          { label: "Open Sales", value: String(posOpen), href: "/pos", tone: "success" },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-3">
        <Link href="/sales" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">My Leads</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{myLeads}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View leads →</p>
        </Link>
        <Link href="/sales?tab=quotations" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">My Quotations</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{myQuotations}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View quotations →</p>
        </Link>
        <Link href="/pos" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Active POS</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{posOpen}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Open POS →</p>
        </Link>
      </div>
    </div>
  );
}
