import Link from "next/link";
import { revenueBreakdown } from "@/lib/dashboard/revenue-breakdown";
import { cookies } from "next/headers";

import { KpiCard } from "@/components/insights/severity";
import React from "react";

import { MobileHomeDashboard } from "@/components/mobile/MobileHomeDashboard";
import { formatMoneyCompact, getAppCurrency, normalizeCurrency } from "@/lib/currency";
import { getOrgModules } from "@/lib/module-access";
import { routeLabel } from "@/lib/nav/registry";
import { can } from "@/lib/permissions";

import { loadAdminDashboardData } from "./admin-data";
import { NeedsActionCard } from "./NeedsActionCard";
import { ALERT_DISMISS_COOKIE, loadNeedsActionData } from "./needs-action-data";
import { Card, CardHead, SectionHead, type PermissionUser } from "./shared";
import { prisma } from "@/lib/prisma";
import { zoneOrDefault, zonedParts } from "@/lib/zoned-time";

/** Channel colours for the cash split: one hue, three strengths. */
const CHANNEL_SWATCH = ["bg-[var(--dc-accent)]", "bg-[var(--dc-accent)]/55", "bg-[var(--dc-accent)]/25"];

/** Static classes so Tailwind sees them; Needs action spans every row on the right. */
const NEEDS_ROW_SPAN: Record<number, string> = { 2: "xl:row-span-2", 3: "xl:row-span-3", 4: "xl:row-span-4" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ── Admin dashboard ───────────────────────────────────────────────────── */

export async function AdminDashboard({
  userName,
  orgId,
  permissionUser,
}: {
  userName: string;
  orgId: string | null;
  permissionUser: PermissionUser;
}) {
  // The business's own time zone decides when "today" starts and which
  // greeting it gets. Kampala unless the organisation says otherwise.
  const orgRow = orgId
    ? await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true, baseCurrency: true } }).catch(() => null)
    : null;
  const zone = zoneOrDefault(orgRow?.timezone ?? null);
  const needsCurrency = normalizeCurrency(orgRow?.baseCurrency ?? null, getAppCurrency());
  // The messaging warning the reader closed, if any (see MessagingAlertBar).
  const closedRaw = Number((await cookies()).get(ALERT_DISMISS_COOKIE)?.value);
  const alertDismissedAt = Number.isFinite(closedRaw) && closedRaw > 0 ? closedRaw : null;
  const [data, needsAction] = await Promise.all([
    loadAdminDashboardData(orgId, zone, orgRow?.baseCurrency ?? null),
    (orgId ? getOrgModules(orgId).catch(() => new Set(["JOBS", "INVOICING", "POS"]) as Set<string>) : Promise.resolve(new Set<string>()))
      .then((modules) => loadNeedsActionData({ orgId, baseCurrency: needsCurrency, modules, alertDismissedAt })),
  ]);
  const {
    currency, orgName, enabledModules, today, recentJobs,
    receivedToday, completedToday,
    cashTodayValue, cashYesterdayValue, salesTodayValue,
    expensesTodayValue,
    revenueTodayValue,
    outstandingValue, outstandingCount, completedUnpaidCount,
    readyForPickupCount,
    statusData, activeJobsCount, receivedMtdCount, completedMtdCount,
    repairsMtd, productsMtd, corporateMtd, totalMtd, revenueTrend,
    totalBankBalance, payablesValue, expensesValue, technicianPayoutsDue,
    leadCountMap, lowStockItems, outOfStockCount, techLeaderboard,
  } = data;

  // Mobile has no floating FAB — New Job is the primary tile here (and in the
  // Jobs list header). The rest are the secondary money shortcuts.
  const quickActions = [
    can.createJob(permissionUser) && enabledModules.has("JOBS") && {
      href: "/jobs/new",
      label: routeLabel("/jobs/new"),
      bg: "bg-[var(--accent)]",
      icon: <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>,
    },
    can.viewFinancials(permissionUser) && enabledModules.has("INVOICING") && {
      href: "/documents/receipts",
      label: routeLabel("/documents/receipts"),
      bg: "bg-[var(--panel-strong)]",
      icon: <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--ink-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>,
    },
    can.openPosSession(permissionUser) && enabledModules.has("POS") && {
      href: "/pos",
      label: routeLabel("/pos"),
      bg: "bg-[var(--panel-strong)]",
      icon: <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--ink-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>,
    },
    can.viewFinancials(permissionUser) && enabledModules.has("INVOICING") && {
      href: "/documents/invoices",
      label: routeLabel("/documents/invoices"),
      bg: "bg-[var(--panel-strong)]",
      icon: <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--ink-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>,
    },
  ].filter(Boolean) as React.ComponentProps<typeof MobileHomeDashboard>["quickActions"];

  // ── Desktop derivations ──────────────────────────────────────────────
  // In East Africa Time whatever clock the server is on. It ran on UTC, three
  // hours behind, so this read "Good evening" under yesterday's date until
  // 03:00. The containers are set to EAT now; saying so here as well means the
  // greeting cannot drift again if that setting is ever lost.
  const hour = zonedParts(today, zone).hour;
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dayLabel = today.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: zone });
  const dateLine = `${dayLabel}${orgName ? ` · ${orgName}` : ""}`;

  // Jobs actually in play — same definition the mobile home screen uses, so the
  // two dashboards can never disagree about what "Active" means.

  const canCreateJob = can.createJob(permissionUser) && enabledModules.has("JOBS");
  // A business without the repair module gets the money, sales and stock
  // parts of this page and none of the job ones.
  const hasJobs = enabledModules.has("JOBS");
  const hasSalesCrm = enabledModules.has("SALES");
  const hasInventory = enabledModules.has("INVENTORY");

  // Cash channels
  const channels = [
    { label: "Repairs", value: repairsMtd, href: "/jobs?status=COMPLETED", show: hasJobs },
    { label: "Products", value: productsMtd, href: "/pos", show: true },
    { label: "Corporate", value: corporateMtd, href: "/documents/invoices", show: true },
  ].filter((c) => c.show);

  // Financial position rows
  const position = [
    { label: "Receivables", sub: `${outstandingCount} open`, value: outstandingValue, tone: outstandingValue > 0 ? "text-[var(--dc-warn)]" : "text-[var(--dc-ink)]", href: "/documents/invoices?status=ISSUED", show: true },
    { label: "Expenses this month", sub: null as string | null, value: expensesValue, tone: "text-[var(--dc-ink)]", href: "/finance/expenses", show: true },
    { label: "Payables", sub: "to suppliers", value: payablesValue, tone: payablesValue > 0 ? "text-[var(--dc-crit)]" : "text-[var(--dc-ink)]", href: "/inventory/supplier-bills?status=POSTED", show: enabledModules.has("PURCHASE_ORDERS") },
    { label: "Tech payouts due", sub: technicianPayoutsDue > 0 ? "pending" : "all clear", value: technicianPayoutsDue, tone: technicianPayoutsDue > 0 ? "text-[var(--dc-warn)]" : "text-[var(--dc-ink)]", href: "/jobs?repairPath=EXTERNAL", show: hasJobs },
    { label: "Bank + cash balance", sub: "across accounts", value: totalBankBalance, tone: "text-[var(--dc-good)]", href: "/finance/bank", show: true },
  ].filter((p) => p.show);

  // Revenue by month, year to date. Bars with month names rather than an
  // unlabelled sparkline, so a month can be read off without opening Reports.
  const rev = revenueTrend.length ? revenueTrend : [{ key: "", revenue: 0, margin: 0 }];
  const maxRev = Math.max(...rev.map((m) => m.revenue), 1);
  const ytdRevenue = rev.reduce((s, m) => s + (m.revenue || 0), 0);
  const ytdMargin = rev.reduce((s, m) => s + (m.margin || 0), 0);
  const marginPct = ytdRevenue > 0 ? Math.round(ytdMargin / ytdRevenue * 100) : 0;
  const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? "";
  const thisMonthRev = rev[rev.length - 1]?.revenue ?? 0;
  const lastMonthRev = rev.length > 1 ? rev[rev.length - 2].revenue : 0;
  const bestMonth = rev.reduce((best, m) => (m.revenue > best.revenue ? m : best), rev[0]);

  // Share of this month's collections by channel, for the split bar.
  const channelTotal = channels.reduce((s, c) => s + Math.max(0, c.value), 0);

  // "120% completed" read as an error; completed and received side by side
  // says the same thing without a percentage that can pass 100.
  const pipelineNote = receivedMtdCount > 0 || completedMtdCount > 0
    ? `· ${completedMtdCount} completed, ${receivedMtdCount} received this month`
    : null;

  // Sales funnel snapshot
  const funnel = [
    { label: "New", status: "NEW", value: leadCountMap.get("NEW") ?? 0 },
    { label: "Qualified", status: "QUALIFIED", value: leadCountMap.get("QUALIFIED") ?? 0 },
    { label: "Proposal", status: "PROPOSAL_SENT", value: leadCountMap.get("PROPOSAL_SENT") ?? 0 },
  ] as const;
  const wonCount = leadCountMap.get("WON") ?? 0;
  const lostCount = leadCountMap.get("LOST") ?? 0;

  // Rows on the right of the bottom grid; Needs action spans all of them.
  const rightRows = 2 + (hasJobs ? 1 : 0) + (hasSalesCrm || hasInventory ? 1 : 0);

  const hotStages = new Set(["AWAITING_APPROVAL", "READY_FOR_PICKUP"]);

  return (
    <div className="space-y-5">

      {/* ── Mobile home screen (unchanged, hidden on desktop) ── */}
      <MobileHomeDashboard
        userName={userName}
        orgName={orgName ?? "Duuka ProMax"}
        receivedToday={receivedToday}
        completedToday={completedToday}
        activeJobsCount={activeJobsCount}
        readyForPickupCount={readyForPickupCount}
        cashTodayValue={cashTodayValue}
        cashYesterdayValue={cashYesterdayValue}
        salesTodayValue={salesTodayValue}
        revenueTodayValue={revenueTodayValue}
        outstandingValue={outstandingValue}
        revenueMtd={totalMtd}
        currency={currency}
        greeting={greeting}
        needsAction={needsAction}
        quickActions={quickActions}
        recentJobs={recentJobs}
        showRepairs={hasJobs}
      />

      {/* ════════ Desktop dashboard — calm layout (hidden on mobile) ════════ */}
      <div className="dash-cal hidden lg:flex lg:flex-col lg:gap-6">

        {/* Greeting */}
        <div className="flex items-center gap-4">
          <div>
            <h2 className="text-[1.25rem] font-bold tracking-[-0.02em] text-[var(--dc-ink)]">{greeting}, {userName}</h2>
            <p className="mt-0.5 text-[0.78125rem] text-[var(--dc-ink-2)]">{dateLine}</p>
          </div>
          {canCreateJob ? (
            <Link href="/jobs/new" className="dc-btn ml-auto inline-flex items-center gap-1.5 rounded-[10px] px-[15px] py-[9px] text-[0.78125rem] font-semibold">
              + {routeLabel("/jobs/new")}
            </Link>
          ) : null}
        </div>

        {/* ── Today: ONE hero number + three live counts ──────────────
            Mirrors the mobile home screen. The old four-equal-KPI row read
            "0 · 0 · 0" first thing in the morning while the pipeline below
            showed dozens of jobs, so the app looked empty; leading with
            revenue-today and pairing it with Active/Due/Ready removes that
            contradiction and gives one obvious "how am I doing?" figure. */}
        <section>
          <SectionHead title="Today" />
          <div className={`grid gap-4 ${hasJobs ? "grid-cols-[1.6fr_1fr_1fr_1fr]" : "grid-cols-[1.6fr_1fr]"}`}>
            <Link href="/documents/receipts" className="dc-card dc-lift block px-6 py-5">
              <p className="text-[0.6875rem] font-semibold text-[var(--dc-ink-3)]">Revenue today</p>
              <p className="mt-2 text-[2.5rem] font-bold leading-none tracking-[-0.03em] tabular-nums text-[var(--dc-accent-2)]">
                {formatMoneyCompact(revenueTodayValue, currency)}
              </p>
              <p className="mt-2.5 text-[0.71875rem] text-[var(--dc-ink-3)]">
                {revenueBreakdown({ total: revenueTodayValue, repairs: cashTodayValue, products: salesTodayValue, showRepairs: hasJobs })
                  .map((part) => `${part.label} ${formatMoneyCompact(part.amount, currency)}`)
                  .join(" · ")}
                {expensesTodayValue > 0 ? <> · <span className="text-[var(--dc-crit)]">{formatMoneyCompact(expensesTodayValue, currency)} out</span></> : null}
              </p>
            </Link>

            {/* Severity, not a text colour. These carried state only as the
                hue of the number — invisible to roughly one man in twelve, and
                to anyone scanning rather than reading, which is everyone
                glancing at a dashboard. KpiCard adds a stripe and a word and
                puts the figure back in ink.

                Active is neutral on purpose: having jobs in progress is the
                normal state of a repair shop, and colouring it teaches people
                to ignore the colours that do mean something. */}
            {hasJobs ? (
              <KpiCard
                title="Active"
                value={String(activeJobsCount)}
                caption={`${receivedToday} in · ${completedToday} done today`}
                tone="neutral"
                href="/jobs"
              />
            ) : null}
            <KpiCard
              title="Due"
              value={formatMoneyCompact(outstandingValue, currency)}
              caption={hasJobs ? `${completedUnpaidCount} completed & unpaid` : "unpaid invoices"}
              tone={outstandingValue > 0 ? "serious" : "good"}
              href="/documents/invoices?status=ISSUED"
            />
            {hasJobs ? (
              <KpiCard
                title="Ready"
                value={String(readyForPickupCount)}
                caption="awaiting pickup"
                tone={readyForPickupCount > 0 ? "warning" : "good"}
                href="/jobs?status=READY_FOR_PICKUP"
              />
            ) : null}
          </div>
        </section>

        {/* ── Repair pipeline: one quiet line ──
            The note was "% conversion", which reads as a sales metric; it is
            actually completed ÷ received for the month (see admin-data.ts). */}
        {hasJobs ? (
        <section>
          <SectionHead
            title="Repair pipeline"
            href="/jobs"
            hrefLabel={`${routeLabel("/jobs")} →`}
            note={pipelineNote ? <span className="text-[0.6875rem] text-[var(--dc-ink-3)]">{pipelineNote}</span> : undefined}
          />
          <Card className="grid grid-cols-8 gap-1 p-2">
            {statusData.map((s) => {
              const hot = hotStages.has(s.key);
              return (
                <Link key={s.key} href={`/jobs?status=${s.key}`} className="flex flex-col items-center gap-1 rounded-xl py-3.5 text-center transition hover:bg-[var(--dc-panel-2)]">
                  <p className={`text-[1.1875rem] font-bold leading-none tabular-nums ${s.value === 0 ? "text-[var(--dc-ink-3)]" : hot ? "text-[var(--dc-accent-2)]" : "text-[var(--dc-ink)]"}`}>{s.value}</p>
                  <p className="text-[0.65625rem] text-[var(--dc-ink-3)]">{s.name}</p>
                </Link>
              );
            })}
          </Card>
        </section>
        ) : null}

        {/* ── Work on the left, the business on the right ──
            Needs action is the longest card and the first thing to read, so it
            takes the left column at full height. The right two columns pair
            cards of similar weight on shared rows, and the grid stretches both
            sides to the same bottom edge instead of leaving one column ragged. */}
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">

          {/* Below xl the columns are too narrow for three; Needs action goes
              full width on top and splits its own groups into two columns. */}
          <div className={`col-span-2 flex flex-col xl:col-span-1 ${NEEDS_ROW_SPAN[rightRows] ?? ""}`}>
            <NeedsActionCard data={needsAction} currency={currency} showJobCount={hasJobs} className="flex-1" />
          </div>

          {/* Row 1 — cash in and the overall position */}
          <Card className="flex flex-col p-5">
            <CardHead title="Cash this month" href="/finance" hrefLabel="Finance →" />
            <p className="text-[0.6875rem] font-semibold text-[var(--dc-ink-3)]">Collected</p>
            <p className="mt-1 text-[1.6875rem] font-bold leading-none tracking-[-0.025em] tabular-nums text-[var(--dc-accent-2)]">{formatMoneyCompact(totalMtd, currency)}</p>
            <p className="mt-1.5 text-[0.6875rem] text-[var(--dc-ink-3)]">
              Today {formatMoneyCompact(revenueTodayValue, currency)} · yesterday {formatMoneyCompact(cashYesterdayValue, currency)}
            </p>
            <div className="mt-auto pt-4">
            {channelTotal > 0 ? (
              <div className="mb-3 flex h-2 overflow-hidden rounded-full bg-[var(--dc-panel-2)]" aria-hidden>
                {channels.map((c, i) => (
                  <span key={c.label} className={CHANNEL_SWATCH[i]} style={{ width: `${(Math.max(0, c.value) / channelTotal) * 100}%` }} />
                ))}
              </div>
            ) : null}
            <div className={`grid gap-2 ${channels.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
              {channels.map((c, i) => (
                <Link key={c.label} href={c.href} className="min-w-0 rounded-[11px] bg-[var(--dc-panel-2)] px-2.5 py-2.5 transition hover:opacity-80">
                  <p className="flex items-center gap-1.5 truncate text-[0.65625rem] text-[var(--dc-ink-3)]">
                    <span className={`h-1.5 w-1.5 rounded-full ${CHANNEL_SWATCH[i]}`} aria-hidden />
                    {c.label}
                  </p>
                  <p className="mt-0.5 whitespace-nowrap text-[0.8125rem] font-bold tabular-nums text-[var(--dc-ink)]">{formatMoneyCompact(c.value, currency)}</p>
                  <p className="text-[0.625rem] tabular-nums text-[var(--dc-ink-3)]">{channelTotal > 0 ? `${Math.round((Math.max(0, c.value) / channelTotal) * 100)}%` : "—"}</p>
                </Link>
              ))}
            </div>
            </div>
          </Card>

          <Card className="p-5">
            <CardHead title="Money position" href="/reports" hrefLabel={`${routeLabel("/reports")} →`} />
            <div className="space-y-0.5">
              {position.map((p) => (
                <Link key={p.label} href={p.href} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-[var(--dc-panel-2)]">
                  <div className="min-w-0">
                    <p className="text-[0.78125rem] text-[var(--dc-ink)]">{p.label}</p>
                    {p.sub ? <p className="text-[0.6875rem] text-[var(--dc-ink-3)]">{p.sub}</p> : null}
                  </div>
                  <p className={`ml-auto text-[0.875rem] font-bold tabular-nums ${p.tone}`}>{formatMoneyCompact(p.value, currency)}</p>
                </Link>
              ))}
            </div>
          </Card>

          {/* Row 2 — revenue by month, across both columns */}
          <Card className="col-span-2 p-5">
            <CardHead
              title="Revenue by month"
              href="/reports"
              hrefLabel={`${routeLabel("/reports")} →`}
              note={<span className="text-[0.65625rem] text-[var(--dc-ink-3)]">margin {marginPct}%</span>}
            />
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <p className="flex items-baseline gap-2">
                <span className="text-[1.375rem] font-bold tracking-[-0.02em] tabular-nums text-[var(--dc-ink)]">{formatMoneyCompact(ytdRevenue, currency)}</span>
                <span className="text-[0.71875rem] text-[var(--dc-ink-3)]">year to date</span>
              </p>
              {rev.length > 1 ? (
                <p className="text-[0.71875rem] text-[var(--dc-ink-3)]">
                  {monthName(rev[rev.length - 1].key)} so far <b className="font-semibold tabular-nums text-[var(--dc-ink)]">{formatMoneyCompact(thisMonthRev, currency)}</b>
                  {" · "}{monthName(rev[rev.length - 2].key)} <b className="font-semibold tabular-nums text-[var(--dc-ink)]">{formatMoneyCompact(lastMonthRev, currency)}</b>
                  {bestMonth.revenue > 0 ? <>{" · "}best {monthName(bestMonth.key)}</> : null}
                </p>
              ) : null}
            </div>
            {ytdRevenue > 0 ? (
              <div className="mt-4 flex h-32 items-end gap-1.5">
                {rev.map((m, i) => {
                  const current = i === rev.length - 1;
                  const pct = Math.max(2, Math.round((m.revenue / maxRev) * 100));
                  return (
                    <Link
                      key={m.key}
                      href={`/documents/invoices?revenue=${m.key.slice(0, 7)}`}
                      aria-label={`${monthName(m.key)}: ${formatMoneyCompact(m.revenue, currency)}. Open the invoices behind this month`}
                      className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--dc-accent)]"
                      title={`${monthName(m.key)}: ${formatMoneyCompact(m.revenue, currency)}. Open the invoices behind this month`}
                    >
                      <span className={`text-[0.5625rem] tabular-nums ${current ? "font-semibold text-[var(--dc-accent-2)]" : "text-[var(--dc-ink-3)]"}`}>
                        {m.revenue > 0 ? formatMoneyCompact(m.revenue, currency).replace(`${currency} `, "") : ""}
                      </span>
                      <span
                        className={`w-full max-w-[44px] rounded-t-[4px] transition-opacity group-hover:opacity-80 ${current ? "bg-[var(--dc-accent)]" : "bg-[var(--dc-accent)]/35"}`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className={`text-[0.625rem] ${current ? "font-semibold text-[var(--dc-ink)]" : "text-[var(--dc-ink-3)]"}`}>{monthName(m.key)}</span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="mt-3 rounded-lg bg-[var(--dc-panel-2)] px-3 py-2 text-[0.75rem] text-[var(--dc-ink-3)]">No revenue yet this year.</p>
            )}
          </Card>

          {/* Row 3 — people and recent work */}
          {hasJobs ? (
            <Card className="p-5">
              <CardHead title="Top technicians" href="/technicians" hrefLabel="Leaderboard →" note={<span className="text-[0.65625rem] text-[var(--dc-ink-3)]">this month</span>} />
              {techLeaderboard.length === 0 ? (
                <p className="rounded-lg bg-[var(--dc-panel-2)] px-3 py-2 text-[0.75rem] text-[var(--dc-ink-3)]">No completed jobs this month.</p>
              ) : (
                <div className="space-y-0.5">
                  {techLeaderboard.slice(0, 4).map((tech, i) => {
                    const avg = tech.count > 0 ? `${(tech.totalDays / tech.count).toFixed(1)}d avg` : null;
                    return (
                      <div key={tech.name} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                        <span className="w-4 text-center text-[0.75rem] font-bold text-[var(--dc-ink-3)]">{i + 1}</span>
                        <div className="min-w-0">
                          <p className="truncate text-[0.78125rem] font-semibold text-[var(--dc-ink)]">{tech.name}</p>
                          <p className="text-[0.65625rem] text-[var(--dc-ink-3)]">{[avg, tech.pending > 0 ? `${tech.pending} in hand` : null].filter(Boolean).join(" · ")}</p>
                        </div>
                        <p className="ml-auto text-[0.8125rem] font-bold tabular-nums text-[var(--dc-ink)]">{tech.count} <span className="text-[0.65625rem] font-normal text-[var(--dc-ink-3)]">done</span></p>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          ) : null}

          {hasJobs ? (
            <Card className="p-5">
              <CardHead title="Recent jobs" href="/jobs" hrefLabel={`${routeLabel("/jobs")} →`} note={<span className="text-[0.65625rem] text-[var(--dc-ink-3)]">last updated</span>} />
              {recentJobs.length === 0 ? (
                <p className="rounded-lg bg-[var(--dc-panel-2)] px-3 py-2 text-[0.75rem] text-[var(--dc-ink-3)]">No jobs yet.</p>
              ) : (
                <div className="space-y-0.5">
                  {recentJobs.map((j) => (
                    <Link key={j.id} href={`/jobs/${j.id}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-[var(--dc-panel-2)]">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${j.dot}`} aria-hidden />
                      <div className="min-w-0">
                        <p className="truncate text-[0.78125rem] font-semibold text-[var(--dc-ink)]">{j.device || "Unnamed device"}</p>
                        <p className="text-[0.65625rem] text-[var(--dc-ink-3)]">{j.statusLabel}</p>
                      </div>
                      <p className="ml-auto shrink-0 text-[0.6875rem] tabular-nums text-[var(--dc-ink-3)]">{j.ago}</p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {/* Row 4 — sales funnel and stock on one line */}
          {hasSalesCrm || hasInventory ? (
            <Card className="col-span-2 flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
              <Link
                href={hasSalesCrm ? "/sales/leads" : "/inventory"}
                className="text-[0.8125rem] font-semibold text-[var(--dc-ink)] transition hover:opacity-80"
              >
                {hasSalesCrm && hasInventory ? "Sales & stock" : hasSalesCrm ? "Sales" : "Stock"}
              </Link>
              {hasSalesCrm ? (
                <div className="flex items-center gap-1">
                  {funnel.map((f, i) => (
                    <React.Fragment key={f.label}>
                      <Link href={`/sales/leads?status=${f.status}`} className="flex items-baseline gap-1.5 rounded-lg px-2 py-1 transition hover:bg-[var(--dc-panel-2)]">
                        <span className="text-[0.9375rem] font-bold tabular-nums text-[var(--dc-ink)]">{f.value}</span>
                        <span className="text-[0.6875rem] text-[var(--dc-ink-3)]">{f.label}</span>
                      </Link>
                      {i < funnel.length - 1 ? <span className="text-[var(--dc-ink-3)]">›</span> : null}
                    </React.Fragment>
                  ))}
                  <span className="mx-2 h-4 w-px bg-[var(--dc-line)]" aria-hidden />
                  <Link href="/sales/leads?status=WON" className="rounded-lg px-2 py-1 text-[0.75rem] text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)]"><b className="font-bold text-[var(--dc-good)]">{wonCount}</b> won</Link>
                  <Link href="/sales/leads?status=LOST" className="rounded-lg px-2 py-1 text-[0.75rem] text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)]"><b className="font-bold text-[var(--dc-crit)]">{lostCount}</b> lost</Link>
                </div>
              ) : null}
              {hasInventory ? (
                <Link href="/inventory?stock=low" className="ml-auto rounded-lg px-2 py-1 text-[0.75rem] text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)]">
                  Low stock <b className={`font-bold ${lowStockItems.length > 0 ? "text-[var(--dc-warn)]" : "text-[var(--dc-ink)]"}`}>{lowStockItems.length}</b>
                  {" · "}out <b className={`font-bold ${outOfStockCount > 0 ? "text-[var(--dc-crit)]" : "text-[var(--dc-ink)]"}`}>{outOfStockCount}</b>
                </Link>
              ) : null}
            </Card>
          ) : null}

        </div>
      </div>
    </div>
  );
}
