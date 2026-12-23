import Link from "next/link";
import { redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { inventoryTabs } from "@/lib/inventory/routes";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { pageAdmits } from "@/lib/nav/page-guards";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { formatMoney, rowToBase } from "@/lib/currency";
import { docNo } from "@/lib/document-number-display";
import { linkRef } from "@/lib/routing/short-ref";
import { creditLeft } from "@/lib/procurement/supplier-credits";
import { PAGE_SIZE, pageHrefBuilder, paginationView, parsePage } from "@/lib/pagination";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function SupplierCreditsPage({ searchParams }: { searchParams: Promise<{ page?: string; branch?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (!pageAdmits("/inventory/supplier-credits", user)) redirect("/inventory");
  const params = await searchParams;
  const page = parsePage(params.page);
  const baseCurrency = org.baseCurrency ?? "UGX";
  // A staff member with a branch sees that branch's credits only (ADR-012).
  const branchView = await resolveBranchView(orgId, user, params.branch);

  const [total, credits, open] = await Promise.all([
    prisma.supplierCredit.count({ where: { orgId, ...branchView.where } }).catch(readFailed("(app)/inventory/supplier-credits/page.tsx", 0)),
    prisma.supplierCredit.findMany({
      where: { orgId, ...branchView.where },
      orderBy: { issuedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { supplier: { select: { name: true } }, bill: { select: { billNumber: true } } },
    }).catch(readFailed("(app)/inventory/supplier-credits/page.tsx", [])),
    prisma.supplierCredit.findMany({
      where: { orgId, ...branchView.where },
      select: { totalAmount: true, usedAmount: true, currency: true, exchangeRateToBase: true },
    }).catch(readFailed("(app)/inventory/supplier-credits/page.tsx", [])),
  ]);
  const toUse = open.reduce((sum, c) => sum + rowToBase({ amount: creditLeft(c), currency: c.currency, exchangeRateToBase: c.exchangeRateToBase }, baseCurrency), 0);
  const pageView = paginationView(page, total, PAGE_SIZE);
  const href = pageHrefBuilder("/inventory/supplier-credits", { branch: branchView.picked ?? "" });

  return (
    <ListPageLayout
      topBar={<HubTabs items={inventoryTabs(user)} />}
      headerNode={
        <>
          {branchView.showPicker ? (
            <div className="flex justify-end max-sm:justify-stretch">
              <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
            </div>
          ) : branchView.showLimitNote && branchView.branchName ? (
            <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
          ) : null}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <StatCards
              cards={[
                { label: "Credit notes", value: total },
                { label: "Credit to use", value: formatMoney(toUse, baseCurrency), tone: toUse > 0 ? "good" : "neutral", muted: toUse === 0 },
              ]}
            />
            <Link href="/inventory/supplier-credits/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New credit note</Link>
          </div>
        </>
      }
    >
      <DataTable stickyHeader
        rows={credits}
        getRowKey={(credit) => credit.id}
        pagination={{ page: pageView.page, pageSize: PAGE_SIZE, total, hrefForPage: href, unit: "credit notes" }}
        empty="No supplier credit notes yet."
        columns={[
          {
            key: "supplier",
            header: "Supplier",
            cell: (credit) => (
              <Link href={`/inventory/supplier-credits/${linkRef(credit.creditNumber, credit.id)}`} className="group/link block min-w-0">
                <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] group-hover/link:underline">{credit.supplier.name}</span>
                <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={credit.creditNumber}>{docNo(credit.creditNumber)}</span>
              </Link>
            ),
          },
          {
            key: "bill",
            header: "Bill",
            className: "hidden text-[var(--ink-muted)] sm:table-cell",
            headerClassName: "hidden sm:table-cell",
            cell: (credit) => (credit.bill ? docNo(credit.bill.billNumber) : "—"),
          },
          {
            key: "date",
            header: "Date",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (credit) => credit.issuedAt.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }),
          },
          {
            key: "status",
            header: "Status",
            cell: (credit) => (creditLeft(credit) > 0 ? <StatusBadge tone="sky">Credit to use</StatusBadge> : <StatusBadge tone="success">Used</StatusBadge>),
          },
          { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (credit) => formatMoney(credit.totalAmount, credit.currency) },
          { key: "left", header: "Left", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (credit) => formatMoney(creditLeft(credit), credit.currency) },
        ]}
      />
    </ListPageLayout>
  );
}
