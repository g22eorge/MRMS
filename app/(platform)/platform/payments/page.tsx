import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { Panel } from "@/components/platform/Panel";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PartTabs } from "@/components/platform/PartTabs";
import { billingEventsPage, countBillingEvents, getMonthlyRevenue, getTotalRevenue } from "@/lib/billing-events";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATMediumDate } from "@/lib/date-eat";
import { PAGE_SIZE, pageHrefBuilder, paginationView, parsePage, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { planLabel } from "@/lib/plan-labels";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { paymentResult, type PaymentKind } from "@/lib/platform/payment-words";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; show?: string }>;
}) {
  await requirePlatformAdmin();

  const params = await searchParams;
  const kind: PaymentKind = params.show === "notices" ? "notices" : "payments";
  const pageSize = parsePageSize(params.size);

  const [counts, totalRevenue, monthRevenue] = await Promise.all([
    countBillingEvents(),
    getTotalRevenue(),
    getMonthlyRevenue(),
  ]);
  const pageView = paginationView(parsePage(params.page), counts[kind], pageSize);
  const rows = await billingEventsPage(kind, pageView.skip, pageView.take);

  const filters = { show: kind === "notices" ? "notices" : "", size: pageSize !== PAGE_SIZE ? pageSize : "" };

  return (
    <div className="space-y-4">
      <StatCards
        phone="compact"
        cards={[
          { label: "Collected this month", value: formatMoney(monthRevenue) },
          { label: "Collected in total", value: formatMoney(totalRevenue) },
          { label: "Payments received", value: counts.paid },
        ]}
      />

      <PartTabs
        label="Payments or notices"
        tabs={[
          { href: PLATFORM_ROUTES.payments, label: "Payments", count: counts.payments, active: kind === "payments" },
          { href: `${PLATFORM_ROUTES.payments}?show=notices`, label: "Notices not applied", count: counts.notices, active: kind === "notices" },
        ]}
      />
      {kind === "notices" ? (
        <p className="px-1 text-[0.8125rem] text-[var(--ink-muted)]">
          Messages from Pesapal that did not change any subscription. One with a business&rsquo;s name is worth checking; one without carried nothing to match it to.
        </p>
      ) : null}

      <DataTable
        stickyHeader
        rows={rows}
        getRowKey={(e) => e.id}
        empty={kind === "notices" ? "No notices." : "No payments yet."}
        columns={[
          {
            key: "date",
            header: "Date",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (e) => formatEATMediumDate(e.createdAt),
          },
          {
            key: "org",
            header: "Business",
            cell: (e) =>
              e.orgName ? (
                <Link href={PLATFORM_ROUTES.org(e.orgId, "billing")} className="font-medium text-[var(--ink)] hover:underline">{e.orgName}</Link>
              ) : (
                <span className="text-[var(--ink-muted)]">Not known</span>
              ),
          },
          { key: "plan", header: "Plan", className: "text-[var(--ink-muted)]", cell: (e) => (e.plan ? planLabel(e.plan) : "—") },
          {
            key: "status",
            header: "Result",
            cell: (e) => {
              const result = paymentResult(e.status);
              return <StatusBadge tone={result.tone}>{result.label}</StatusBadge>;
            },
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums",
            cell: (e) => (e.amount > 0 ? formatMoney(e.amount, normalizeCurrency(e.currency, "UGX")) : "—"),
          },
          {
            key: "reference",
            header: "Reference",
            className: "mono max-w-[160px] truncate text-[var(--ink-muted)]",
            cell: (e) => (e.txRef ? <span title={e.txRef}>{e.txRef}</span> : "—"),
          },
        ]}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit={kind}
        hrefForPage={pageHrefBuilder(PLATFORM_ROUTES.payments, filters)}
        pageSize={pageSize}
        hrefForSize={sizeHrefBuilder(PLATFORM_ROUTES.payments, filters)}
      />

      {/* These answer what the list cannot: whether money can be taken at all,
          each business against its subscription, and whether one Pesapal
          payment was applied. */}
      <Panel title="Checks" description="For when a payment looks wrong. Each opens a technical report in a new tab.">
        <div className="flex flex-wrap gap-2">
          <Button href="/api/admin/pesapal-health" external target="_blank" rel="noopener" variant="secondary" size="sm">Can payments be taken?</Button>
          <Button href="/api/admin/billing-reconcile" external target="_blank" rel="noopener" variant="secondary" size="sm">Payments against subscriptions</Button>
          <Button href="/api/admin/verify-payments" external target="_blank" rel="noopener" variant="secondary" size="sm">Look up a payment</Button>
        </div>
      </Panel>
    </div>
  );
}
