import { can } from "@/lib/permissions";
export const dynamic = "force-dynamic";

import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { pageAdmits } from "@/lib/nav/page-guards";
import { shortId } from "@/lib/routing/short-ref";
import { startOfDayIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { orgDb } from "@/lib/db";
import { StatCards } from "@/components/ui/StatCards";
import { enumLabel } from "@/lib/labels";
import { ServiceHubNav } from "@/components/service/ServiceHubNav";
import { formatEATShortDate, formatEATTime } from "@/lib/date-eat";
import { formatMoneyCompact } from "@/lib/currency";
import { resolveTechCost } from "@/lib/billing";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

const ACTIVE_VISIT_STATUSES = ["SCHEDULED", "EN_ROUTE", "ARRIVED"] as const;
const OPEN_COMPLAINT_STATUSES = ["RECEIVED", "ACKNOWLEDGED", "INVESTIGATING"] as const;
// The same jobs Payables lists as technician payouts, so the two pages agree.
const PAID_PATH_STATUSES = ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"] as const;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass =
  "flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function ServiceHubPage() {
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  // Front desk opens this overview but not Field visits or Complaints: those
  // figures show without a link for them (link audit, 2026-12-08).
  const opens = (href: string) => canFollow(href, user);
  if (!pageAdmits("/service", user)) {
    redirect("/dashboard");
  }

  const db = orgDb(orgId);
  const currency = org.baseCurrency;

  const now = new Date();
  const tz = org.timezone;
  const dayStart = startOfDayIn(now, tz);
  const dayEnd = startOfDayIn(now, tz, 1);

  // Someone limited to a branch gets that branch's figures only (ADR-012).
  const branchScope = branchWhere(user);
  const visitsTodayWhere = {
    orgId,
    ...branchScope,
    status: { in: [...ACTIVE_VISIT_STATUSES] },
    scheduledAt: { gte: dayStart, lt: dayEnd },
  };
  const openComplaintsWhere = {
    orgId,
    ...branchScope,
    status: { in: [...OPEN_COMPLAINT_STATUSES] },
  };
  const unpaidPayoutWhere = {
    orgId,
    ...branchScope,
    repairPath: "EXTERNAL" as const,
    externalPaid: false,
    status: { in: [...PAID_PATH_STATUSES] },
  };

  const [
    openJobs,
    pendingIntake,
    visitsTodayCount,
    openComplaintsCount,
    unpaidPayouts,
    todaysVisits,
    openComplaints,
  ] = await Promise.all([
    db.job.count({ where: { orgId, ...branchScope, status: { notIn: [...FINISHED_JOB_STATUSES] } } }).catch(readFailed("(app)/service/page.tsx", null)),
    db.repairRequest.count({ where: { orgId, ...branchScope, requestStatus: { in: ["PENDING_INTAKE", "PENDING_FRONT_DESK"] } } }).catch(readFailed("(app)/service/page.tsx", null)),
    db.fieldVisit.count({ where: visitsTodayWhere }).catch(readFailed("(app)/service/page.tsx", null)),
    db.complaint.count({ where: openComplaintsWhere }).catch(readFailed("(app)/service/page.tsx", null)),
    db.job.findMany({
      where: unpaidPayoutWhere,
      select: { id: true, externalTechFee: true, externalTechBill: true },
      take: 1000,
    }).catch(() => [] as { id: string; externalTechFee: number | null; externalTechBill: number | null }[]),
    db.fieldVisit.findMany({
      where: visitsTodayWhere,
      select: {
        id: true,
        type: true,
        status: true,
        scheduledAt: true,
        address: true,
        contactName: true,
        assignedTo: { select: { name: true } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 6,
    }).catch(readFailed("(app)/service/page.tsx", [])),
    db.complaint.findMany({
      where: openComplaintsWhere,
      select: {
        id: true,
        complaintNumber: true,
        status: true,
        category: true,
        clientName: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 6,
    }).catch(readFailed("(app)/service/page.tsx", [])),
  ]);

  // What is still owed on each: the technician's cost (fee override, else
  // their bill) less payouts already recorded, as Payables and the dashboard
  // work it out. This used to sum the fee override alone, which missed every
  // job priced from the technician's bill and every part payment.
  const payoutTotals = await getTechnicianPayoutTotalsByJobIds(unpaidPayouts.map((j) => j.id), orgId).catch(readFailed("(app)/service/page.tsx", new Map()));
  const owedPerJob = unpaidPayouts.map((j) =>
    Math.max(0, resolveTechCost(j.externalTechFee, j.externalTechBill) - (payoutTotals.get(j.id)?.paidAmount ?? 0)),
  );
  const payoutCount = owedPerJob.filter((v) => v > 0).length;
  const payoutOwed = owedPerJob.reduce((sum, v) => sum + v, 0);

  return (
    <div className="space-y-4 pb-24 lg:pb-6">

      <ServiceHubNav viewer={{ role: user.role, permissions: user.permissions ?? [] }} workersLabel={sw.staged ? sw.Workers : undefined} />

      {/* Phone: StatCards render from lg up, so a compact linked number strip. */}
      <div className="grid grid-cols-4 divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] lg:hidden">
        {([
          { label: "Open jobs", value: openJobs, href: "/jobs", warn: false },
          { label: "Requests", value: pendingIntake, href: "/intake", warn: (pendingIntake ?? 0) > 0 },
          { label: "Visits today", value: visitsTodayCount, href: "/field", warn: false },
          { label: "Complaints", value: openComplaintsCount, href: "/complaints", warn: (openComplaintsCount ?? 0) > 0 },
        ]).map(({ label, value, href, warn }) => (
          opens(href) ? (
            <Link key={label} href={href} className="flex flex-col items-center px-1 py-3 text-center active:bg-[var(--panel-strong)]/50">
              <p className={`text-[1.375rem] font-bold leading-none tabular-nums ${warn ? "text-amber-600 dark:text-amber-400" : "text-[var(--ink)]"}`}>{value ?? "—"}</p>
              <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
            </Link>
          ) : (
            <div key={label} className="flex flex-col items-center px-1 py-3 text-center">
              <p className={`text-[1.375rem] font-bold leading-none tabular-nums ${warn ? "text-amber-600 dark:text-amber-400" : "text-[var(--ink)]"}`}>{value ?? "—"}</p>
              <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
            </div>
          )
        ))}
      </div>

      {/* No header card: the layout names the page, and each card below
          already links to its list (Jobs, Intake, Visits, Complaints). */}
      <StatCards
        cards={[
          { label: "Open jobs", value: openJobs ?? "—", href: "/jobs" },
          { label: "Requests waiting", value: pendingIntake ?? "—", sub: "Not yet reviewed", tone: (pendingIntake ?? 0) > 0 ? "warn" : "neutral", muted: pendingIntake === 0, href: "/intake" },
          { label: "Visits today", value: visitsTodayCount ?? "—", muted: visitsTodayCount === 0, href: opens("/field") ? "/field" : undefined },
          { label: "Open complaints", value: openComplaintsCount ?? "—", tone: (openComplaintsCount ?? 0) > 0 ? "warn" : "neutral", muted: openComplaintsCount === 0, href: opens("/complaints") ? "/complaints" : undefined },
        ]}
      />

      {/* What outside technicians are still owed: a plain line, not a fifth card. */}
      {can.viewTotals(user) ? <Link
        href="/jobs"
        className={`${cardClass} flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-[0.8125rem] transition hover:bg-[var(--panel-strong)]/50`}
      >
        <span className="font-semibold text-[var(--ink)]">{sw.staged ? "Outside work not yet paid" : "Technician payouts not yet paid"}</span>
        {payoutCount > 0 ? (
          <span className="text-[var(--ink-muted)]">
            <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">{formatMoneyCompact(payoutOwed, currency)}</span>
            {" owed on "}
            <span className="tabular-nums">{payoutCount}</span> {payoutCount === 1 ? "job" : "jobs"}
          </span>
        ) : (
          <span className="text-[var(--ink-muted)]">Nothing owed</span>
        )}
      </Link> : null}

      {/* At a glance: today's field visits and open complaints. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={cardClass}>
          <div className={cardHeadClass}>
            <p>Today&apos;s field visits</p>
            {opens("/field") ? <Link href="/field" className="text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">All visits</Link> : null}
          </div>
          <div className="divide-y divide-[var(--line)]">
            {todaysVisits.map((visit) => (
              opens("/field") ? (
              <Link key={visit.id} href={`/field/${shortId(visit.id)}`} className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--panel-strong)]/50">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">
                    {visit.contactName ?? visit.address}
                  </p>
                  <p className="flex min-w-0 gap-x-2 text-xs text-[var(--ink-muted)]">
                    <span className="shrink-0">{enumLabel(visit.type)}</span>
                    {visit.assignedTo?.name ? <span className="truncate">{visit.assignedTo.name}</span> : null}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums text-[var(--ink)]">{formatEATTime(visit.scheduledAt)}</p>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">{enumLabel(visit.status)}</p>
                </div>
              </Link>
              ) : (
              <div key={visit.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">
                    {visit.contactName ?? visit.address}
                  </p>
                  <p className="flex min-w-0 gap-x-2 text-xs text-[var(--ink-muted)]">
                    <span className="shrink-0">{enumLabel(visit.type)}</span>
                    {visit.assignedTo?.name ? <span className="truncate">{visit.assignedTo.name}</span> : null}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums text-[var(--ink)]">{formatEATTime(visit.scheduledAt)}</p>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">{enumLabel(visit.status)}</p>
                </div>
              </div>
              )
            ))}
            {todaysVisits.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">No field visits scheduled for today.</p>
            ) : null}
          </div>
        </div>

        <div className={cardClass}>
          <div className={cardHeadClass}>
            <p>Open complaints</p>
            {opens("/complaints") ? <Link href="/complaints" className="text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">All complaints</Link> : null}
          </div>
          <div className="divide-y divide-[var(--line)]">
            {openComplaints.map((complaint) => (
              opens("/complaints") ? (
              <Link key={complaint.id} href={`/complaints?edit=${complaint.id}`} className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--panel-strong)]/50">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">{complaint.clientName}</p>
                  <p className="flex min-w-0 gap-x-2 text-xs text-[var(--ink-muted)]">
                    <span className="mono shrink-0">{docNo(complaint.complaintNumber)}</span>
                    <span className="truncate">{enumLabel(complaint.category)}</span>
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">{enumLabel(complaint.status)}</p>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">{formatEATShortDate(complaint.createdAt)}</p>
                </div>
              </Link>
              ) : (
              <div key={complaint.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">{complaint.clientName}</p>
                  <p className="flex min-w-0 gap-x-2 text-xs text-[var(--ink-muted)]">
                    <span className="mono shrink-0">{docNo(complaint.complaintNumber)}</span>
                    <span className="truncate">{enumLabel(complaint.category)}</span>
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">{enumLabel(complaint.status)}</p>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">{formatEATShortDate(complaint.createdAt)}</p>
                </div>
              </div>
              )
            ))}
            {openComplaints.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">No open complaints.</p>
            ) : null}
          </div>
        </div>
      </div>

    </div>
  );
}
