// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { SEVERITY, SEVERITY_ORDER, type Severity } from "@/components/insights/severity";
import { redirect } from "next/navigation";
import { plural } from "@/lib/plural";

import { BusinessCopilot } from "@/components/ai-insights/BusinessCopilot";
import { InsightsWorkspace } from "@/components/ai-insights/InsightsWorkspace";
import { buildBusinessDataPack, pctChange } from "@/lib/ai/business-metrics";
import { formatMoneyCompact } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { getCurrentUserRole } from "@/lib/session";


// Risk carries a severity assigned where it is built, from the condition that
// produced it — not inferred from its wording later.
type Risk = { severity: Severity; text: string };
const r = (severity: Severity, text: string): Risk => ({ severity, text });

/**
 * Today, at the top, because it is the question asked most often.
 *
 * "How much have I collected today?" is what someone asks at closing time, and
 * until now the page could not answer it — every figure was a calendar month,
 * so the smallest window was "this month so far".
 *
 * Deliberately without severity chips, unlike everything below it. A partial
 * day cannot be judged: at nine in the morning you have collected nothing and
 * spent nothing, and painting that red would be noise that teaches people to
 * ignore the colours that do mean something. Today is reported; the month is
 * assessed.
 */
function TodayStrip({
  today, currency,
}: {
  today: { date: string; collected: number; collectedYesterday: number; spent: number; expensesPaid: number; supplierPaid: number; netCash: number };
  currency: string;
}) {
  const vsYesterday = today.collected - today.collectedYesterday;
  const day = new Date(`${today.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return (
    <section className="dc-card px-4 py-3">
      {/* The date is a header, and the three figures a grid — as an inline flex
          row the fourth item wrapped alone onto its own line, which read as a
          mistake rather than a layout. A grid wraps two-and-two, which looks
          deliberate at any width. */}
      <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">
        Today <span className="ml-1.5 font-normal normal-case tracking-normal text-[var(--ink-muted)]/80">{day}</span>
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <div className="min-w-0">
          <Link href="/finance" className="block leading-5 text-[0.6875rem] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]">Collected</Link>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(today.collected, currency)}</p>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">
            {today.collectedYesterday === 0 && today.collected === 0
              ? "nothing yesterday either"
              : `${vsYesterday >= 0 ? "+" : "−"}${formatMoneyCompact(Math.abs(vsYesterday), currency)} vs yesterday`}
          </p>
        </div>

        <div className="min-w-0">
          <Link href="/finance/expenses" className="block leading-5 text-[0.6875rem] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]">Spent</Link>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(today.spent, currency)}</p>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">
            {formatMoneyCompact(today.expensesPaid, currency)} expenses · {formatMoneyCompact(today.supplierPaid, currency)} suppliers
          </p>
        </div>

        <div className="min-w-0">
          <p className="block leading-5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Net</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(today.netCash, currency)}</p>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">collected less spent</p>
        </div>
      </div>
    </section>
  );
}




/**
 * The risk list: ordered by severity, and showing it.
 *
 * Previously every item was an identical bordered box, so nine overdue invoices
 * and a mild note about stale updates read with exactly the same weight. The
 * list is now sorted worst-first and each row carries a stripe, a dot and a
 * word — the same three encodings as the tiles, so the two agree.
 */

function RiskCard({ title, items, empty }: { title: string; items: Risk[]; empty: string }) {
  const sorted = [...items].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );
  return (
    <section className="dc-card px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">{title}</p>
        {sorted.length ? (
          <span className="text-[0.6875rem] font-semibold tabular-nums text-[var(--ink-muted)]">{sorted.length}</span>
        ) : null}
      </div>
      {sorted.length ? (
        <ul className="mt-3 space-y-1.5">
          {sorted.map((item) => {
            const s = SEVERITY[item.severity];
            return (
              <li key={item.text} className="relative overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] py-2 pl-4 pr-3">
                <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${s.stripe}`} />
                <span className={`mb-0.5 flex items-center gap-1 text-[0.6875rem] font-semibold ${s.chip}`}>
                  <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
                  {s.label}
                </span>
                <span className="block text-sm leading-6 text-[var(--ink)]">{item.text}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-sm text-[var(--ink-muted)]">
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          {empty}
        </p>
      )}
    </section>
  );
}

/**
 * The action list.
 *
 * Numbered, unlike the risks — because here the order is the content. These are
 * ranked by what to do first, and a reader who does only the first one has done
 * the most useful thing available. Numbering a list that is not a sequence would
 * be decoration; numbering this one is information.
 */
function ActionCard({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <section className="dc-card px-3 py-2.5">
      <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">{title}</p>
      {items.length ? (
        <ol className="mt-3 space-y-1.5">
          {items.map((item, i) => (
            <li key={item} className="flex gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/12 text-[0.6875rem] font-bold tabular-nums text-[var(--accent)]">
                {i + 1}
              </span>
              <span className="text-sm leading-6 text-[var(--ink)]">{item}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink-muted)]">{empty}</p>
      )}
    </section>
  );
}

export default async function AiInsightsPage() {
  const { user } = await getCurrentUserRole();
  if (!can.viewAccountsSummary(user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");

  const data = await buildBusinessDataPack(user.orgId);
  const { currency, repairs, sales, finance, inventory } = data;
  const targetProgress = sales.targetProgressPct !== null ? Math.min(999, sales.targetProgressPct) : null;

  // Severity is assigned where the item is built, from the condition that
  // produced it — not inferred from the wording later. "critical" is money
  // already at risk or leaving; "serious" is work that has stalled long enough
  // to cost a customer; "warning" is worth knowing before it becomes either.
  const risks: Risk[] = [
    repairs.overdueJobs ? r("serious", `${plural(repairs.overdueJobs, "open repair job")} ${repairs.overdueJobs === 1 ? "is" : "are"} older than 7 days. Prioritise diagnosis, approvals, parts, or technician reassignment.`) : null,
    repairs.staleJobs ? r("warning", `${plural(repairs.staleJobs, "open job")} ${repairs.staleJobs === 1 ? "has" : "have"} not been updated for 3+ days. Ask owners to add notes or move status.`) : null,
    repairs.awaitingApproval ? r("warning", `${plural(repairs.awaitingApproval, "job")} ${repairs.awaitingApproval === 1 ? "is" : "are"} awaiting client approval. Follow up before they become stale.`) : null,
    repairs.waitingForParts ? r("warning", `${plural(repairs.waitingForParts, "job")} ${repairs.waitingForParts === 1 ? "is" : "are"} waiting for parts. Check low-stock items and pending purchase orders.`) : null,
    inventory.lowStockParts ? r("warning", `${inventory.lowStockParts} active part(s) are at or below reorder level. Review Stock Alerts and create purchase requests/orders.`) : null,
    finance.overdueInvoices ? r("critical", `${plural(finance.overdueInvoices, "invoice")} ${finance.overdueInvoices === 1 ? "is" : "are"} overdue. Receivables at risk: ${formatMoneyCompact(finance.receivables, currency)}.`) : null,
    finance.overdueSupplierBills ? r("serious", `${plural(finance.overdueSupplierBills, "supplier bill")} ${finance.overdueSupplierBills === 1 ? "is" : "are"} overdue. Payables outstanding: ${formatMoneyCompact(finance.payables, currency)}.`) : null,
    finance.cashReceived < finance.cashReceivedPrev ? r("serious", `Cash received is down ${Math.abs(pctChange(finance.cashReceived, finance.cashReceivedPrev)).toFixed(1)}% versus last month. Review collections, POS sales, and invoice payments.`) : null,
    finance.cashMarginSignal < 0 ? r("critical", `You are spending more than you are taking in, once expenses and external repair costs are counted. Cut non-essential spend or chase collections.`) : null,
  ].filter((item): item is Risk => Boolean(item));

  const recommendations = [
    inventory.lowStockParts ? "Create purchase requests for the most critical low-stock repair parts before accepting jobs that depend on them." : null,
    repairs.overdueJobs ? "Run a daily stuck-job standup: owner, blocker, next action, and promised client update for every job older than 7 days." : null,
    repairs.awaitingApproval ? "Assign OPS/front desk to contact clients awaiting approval and record each decision on the job timeline." : null,
    finance.receivables > 0 ? "Prioritise collections by oldest and largest issued invoices; issue receipts immediately after payment." : null,
    inventory.openPurchaseOrders ? "Review open purchase orders and confirm expected delivery dates with suppliers." : null,
    sales.openLeads ? "Work the open sales pipeline by next follow-up date; focus first on high estimated-value qualified/proposal leads." : null,
    targetProgress !== null && targetProgress < 80 ? "Sales target progress is below 80%; increase follow-ups, campaigns, and quote conversion reviews this week." : null,
    repairs.completedThisMonth ? "Compare technician turnaround times and external repair costs before assigning the next batch of work." : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <InsightsWorkspace
      copilot={<BusinessCopilot />}
      figures={
        <>
      <TodayStrip today={data.today} currency={currency} />

      {/* Four health cards, the boxes of figures by area and the breakdown
          charts used to sit here. All of them repeated Reports, Finance or the
          dashboard; this page keeps what only it has: today, what needs
          attention, what to do next and the assistant. */}

      <div className="grid gap-4 xl:grid-cols-2">
        <RiskCard title="Needs your attention" items={risks} empty="Nothing needs chasing right now." />
        <ActionCard title="What to do next" items={recommendations} empty="Nothing to act on today." />
      </div>

        </>
      }
    />
  );
}
