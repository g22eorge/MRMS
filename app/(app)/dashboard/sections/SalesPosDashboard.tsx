import { loadOrgZone } from "@/lib/org-zone";
import { startOfDayIn } from "@/lib/date-ranges";
import Link from "next/link";

import { StickyKpiRow } from "@/components/mobile/StickyKpiRow";
import { formatMoney } from "@/lib/currency";
import { loadMoneyReceivedByStaff } from "@/lib/finance/staff-revenue";
import { prisma } from "@/lib/prisma";

import { loadOrgBaseCurrency, type BranchScope } from "./data";
import { DashboardHero } from "./shared";
import { readFailed } from "@/lib/read-failed";

/**
 * The cashier's day: what they have taken at the till today, read from the
 * payments on their own sales. (It used to read PosSession, which nothing
 * creates, so it always showed zero.)
 */
export async function SalesPosDashboard({ userId, orgId, branch = {} }: { userId: string; orgId: string | null; branch?: BranchScope }) {
  const currency = await loadOrgBaseCurrency(orgId);
  const todayStart = startOfDayIn(new Date(), await loadOrgZone(orgId));
  const mine = { ...(orgId ? { orgId } : {}), createdById: userId };

  const [money, salesToday, openSales] = await Promise.all([
    // The one rule for money in, the cashier's own till sales: payments less
    // refunds, write-offs left out (finding 100).
    orgId
      ? loadMoneyReceivedByStaff({ orgId, baseCurrency: currency, range: { start: todayStart }, branchId: branch.branchId }).catch(readFailed("(app)/dashboard/sections/SalesPosDashboard.tsx", null))
      : Promise.resolve(null),
    prisma.sale.count({ where: { ...mine, ...branch, createdAt: { gte: todayStart } } }).catch(readFailed("(app)/dashboard/sections/SalesPosDashboard.tsx", 0)),
    prisma.sale.count({ where: { ...mine, ...branch, status: "OPEN" } }).catch(readFailed("(app)/dashboard/sections/SalesPosDashboard.tsx", 0)),
  ]);
  const takenToday = money?.staff.find((row) => row.userId === userId)?.pos ?? 0;

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Point of Sale"
        summary="Your sales at the till today."
        primaryHref="/pos"
        primaryLabel="Go to Point of Sale"
      />

      <StickyKpiRow
        items={[
          { label: "Taken Today", value: formatMoney(takenToday, currency), href: "/pos", tone: "success" },
          { label: "Sales Today", value: String(salesToday), href: "/pos" },
          { label: "Open Sales", value: String(openSales), href: "/pos", tone: openSales > 0 ? "warning" : undefined },
        ]}
      />

      <Link href="/pos" className="dc-card block px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
        <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">
          {openSales > 0 ? `${openSales} sale${openSales === 1 ? "" : "s"} still open` : "No open sales"}
        </p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          {openSales > 0 ? "Take payment or void them before you count the till." : "Start a new sale from Point of Sale."}
        </p>
        <p className="mt-3 text-xs font-medium text-[var(--accent)]">Open Point of Sale →</p>
      </Link>
    </div>
  );
}
