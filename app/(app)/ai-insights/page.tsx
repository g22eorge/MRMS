// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { SEVERITY, ToneNote } from "@/components/insights/severity";
import { redirect } from "next/navigation";

import { BusinessCopilot } from "@/components/ai-insights/BusinessCopilot";
import { FirstDays } from "@/components/ai-insights/FirstDays";
import { InsightsWorkspace } from "@/components/ai-insights/InsightsWorkspace";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { buildBusinessDataPack } from "@/lib/ai/business-metrics";
import { canReach, findingsFor, type Finding } from "@/lib/ai/findings";
import { hasAnyRecords } from "@/lib/ai/has-records";
import { firstRecords, starterQuestions } from "@/lib/ai/starter-questions";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { branchWhere } from "@/lib/branches/scope";
import { formatMoneyCompact } from "@/lib/currency";
import { formatEATMediumDate } from "@/lib/date-eat";
import { getOrgModules } from "@/lib/module-access";
import { whatsAppTrouble } from "@/lib/notifications/whatsapp-renewal";
import { pageAdmits } from "@/lib/nav/page-guards";
import { getCurrentUserRole } from "@/lib/session";


const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

type Today = { date: string; collected: number; collectedYesterday: number; spent: number; expensesPaid: number; supplierPaid: number; netCash: number };

/**
 * Today, at the top, because it is the question asked most often: "how much
 * have I collected today?" is what someone asks at closing time.
 *
 * Deliberately without a tone, unlike the findings below it. A partial day
 * cannot be judged: at nine in the morning nothing has been collected or
 * spent, and marking that red would teach people to ignore the colours that do
 * mean something. Today is reported; the month is assessed.
 */
function TodayFigures({ today, currency }: { today: Today; currency: string }) {
  const vsYesterday = today.collected - today.collectedYesterday;
  const collectedSub =
    today.collectedYesterday === 0 && today.collected === 0
      ? "Nothing yesterday either"
      : `${formatMoneyCompact(Math.abs(vsYesterday), currency)} ${vsYesterday >= 0 ? "more" : "less"} than yesterday`;
  // The split only says something when both parts are spent (AK2b).
  const spentSub = today.expensesPaid > 0 && today.supplierPaid > 0
    ? `${formatMoneyCompact(today.expensesPaid, currency)} expenses, ${formatMoneyCompact(today.supplierPaid, currency)} to suppliers`
    : today.supplierPaid > 0 ? "To suppliers" : today.expensesPaid > 0 ? "Expenses" : undefined;
  const collected = formatMoneyCompact(today.collected, currency);
  const spent = formatMoneyCompact(today.spent, currency);
  const net = formatMoneyCompact(today.netCash, currency);
  const day = formatEATMediumDate(`${today.date}T12:00:00`);
  const rowLabel = "text-[0.8125rem] font-medium text-[var(--ink)]";
  const rowSub = "text-[0.75rem] text-[var(--ink-muted)]";
  const rowValue = "shrink-0 text-right text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]";
  return (
    <>
      <StatCards
        columns={3}
        cards={[
          { label: "Collected today", value: collected, sub: collectedSub, href: "/finance" },
          { label: "Spent today", value: spent, sub: spentSub, href: "/finance/expenses" },
          { label: "Left over today", value: net },
        ]}
      />

      {/* The cards show on a laptop only; a phone gets the same three figures as rows. */}
      <section className={`${cardClass} lg:hidden`}>
        <h2 className={cardHead}>Today, {day}</h2>
        <div className="divide-y divide-[var(--line)]">
          <Link href="/finance" className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className={`block ${rowLabel}`}>Collected</span>
              <span className={`block ${rowSub}`}>{collectedSub}</span>
            </span>
            <span className={rowValue}>{collected}</span>
          </Link>
          <Link href="/finance/expenses" className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className={`block ${rowLabel}`}>Spent</span>
              <span className={`block ${rowSub}`}>{spentSub}</span>
            </span>
            <span className={rowValue}>{spent}</span>
          </Link>
          <div className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className={`block ${rowLabel}`}>Left over</span>
            </span>
            <span className={rowValue}>{net}</span>
          </div>
        </div>
      </section>
    </>
  );
}

function FindingLink({ item }: { item: Finding }) {
  if (!item.href) return null;
  return (
    <Link href={item.href} className="whitespace-nowrap font-medium text-[var(--ink)] underline underline-offset-2">
      {item.linkLabel}
    </Link>
  );
}

/**
 * The findings, worst first (lib/ai/findings.ts): what it is, how serious it is,
 * what to do and where to do it. The seriousness is a dot and a word, never colour alone.
 */
function FindingsCard({ title, items, empty }: { title: string; items: Finding[]; empty: string }) {
  return (
    <section className={cardClass}>
      <h2 className={`${cardHead} flex items-baseline justify-between gap-2`}>
        <span>{title}</span>
        {items.length ? (
          <span className="text-[0.75rem] font-medium tabular-nums text-[var(--ink-muted)]">{items.length}</span>
        ) : null}
      </h2>
      {items.length ? (
        <DataTable
          frameless
          rows={items}
          getRowKey={(item) => item.key}
          columns={[
            {
              key: "finding",
              header: "What we found",
              cell: (item) => <span className="text-[0.8125rem] leading-5 text-[var(--ink)]">{item.text}</span>,
            },
            {
              key: "severity",
              header: "How serious",
              className: "whitespace-nowrap",
              cell: (item) => <ToneNote tone={item.severity}>{SEVERITY[item.severity].label}</ToneNote>,
            },
            {
              key: "todo",
              header: "What to do",
              cell: (item) => (
                <span className="text-[0.8125rem] leading-5 text-[var(--ink-muted)]">
                  {item.todo} <FindingLink item={item} />
                </span>
              ),
            },
          ]}
          renderMobileCard={(item) => (
            <div className="min-w-0 space-y-1 px-4 py-2.5">
              <ToneNote tone={item.severity}>{SEVERITY[item.severity].label}</ToneNote>
              <p className="text-[0.8125rem] leading-5 text-[var(--ink)]">{item.text}</p>
              <p className="text-[0.8125rem] leading-5 text-[var(--ink-muted)]">
                {item.todo} <FindingLink item={item} />
              </p>
            </div>
          )}
        />
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">{empty}</p>
      )}
    </section>
  );
}

export default async function AiInsightsPage() {
  const { user } = await getCurrentUserRole();
  if (!pageAdmits("/ai-insights", user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");

  // ADR-012: a person limited to a branch gets that branch's figures.
  const [data, modules, started, sw, trouble] = await Promise.all([
    buildBusinessDataPack(user.orgId, new Date(), branchWhere(user)),
    getOrgModules(user.orgId) as Promise<Set<string>>,
    hasAnyRecords(user.orgId),
    loadScreenWords(user.orgId),
    whatsAppTrouble(user.orgId),
  ]);
  const { currency } = data;

  const findings = findingsFor({ ...data, whatsAppTrouble: trouble }, modules, user);

  return (
    <InsightsWorkspace
      copilot={<BusinessCopilot starters={starterQuestions(modules, sw)} />}
      figures={
        !started ? (
          <FirstDays records={firstRecords(modules, sw).filter((r) => canReach(r.href, modules, user))} />
        ) : (
        <>
          <TodayFigures today={data.today} currency={currency} />

          {/* This page keeps what only it has: today, what needs attention,
              and the question box; each finding says what to do (AK2c). The rest lives in Reports,
              Finance and the dashboard. */}
          <FindingsCard title="Needs your attention" items={findings} empty="Nothing urgent in your figures right now." />
        </>
        )
      }
    />
  );
}
