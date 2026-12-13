"use client";

import { planLabel } from "@/lib/plan-labels";
import { useState, useMemo } from "react";
import Link from "next/link";
import { PLATFORM_PLAN_TONE, PLATFORM_ROUTES, PLATFORM_STATUS_LABEL, PLATFORM_STATUS_TONE, platformStatus, platformStatusLabel } from "@/lib/platform/routes";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge, toneFor } from "@/components/ui/StatusBadge";

import { platformSelectClass } from "@/components/platform/Panel";
import { formatEATMediumDate } from "@/lib/date-eat";

export type OrgRow = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  billingStatus: string;
  isActive: boolean;
  trialEndsAt: Date | null;
  planRenewsAt: Date | null;
  createdAt: Date;
  _count: { users: number };
  /** Jobs, quotations, invoices and sales made this month. Null when it could not be counted. */
  activity: number | null;
};

function TrialBadge({ trialEndsAt }: { trialEndsAt: Date | null }) {
  if (!trialEndsAt) return <span className="text-[var(--ink-muted)]">—</span>;
  const days = Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86_400_000);
  if (days < 0) return <StatusBadge tone="danger">Expired</StatusBadge>;
  if (days <= 3) return <StatusBadge tone="danger">{days} {days === 1 ? "day" : "days"} left</StatusBadge>;
  if (days <= 7) return <StatusBadge tone="warning">{days} {days === 1 ? "day" : "days"} left</StatusBadge>;
  return <span className="text-[var(--ink-muted)]">{days} {days === 1 ? "day" : "days"} left</span>;
}

function fmt(d: Date | null | string) {
  if (!d) return "—";
  return formatEATMediumDate(d);
}

export function OrgTable({ orgs }: { orgs: OrgRow[] }) {
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  // Deactivated organisations have their own list. They used to sit among the
  // live ones at 40% opacity, which made the page look like it was still
  // loading and left the count of real customers to be worked out by eye.
  const [view, setView] = useState<"active" | "deactivated">("active");
  const activeCount = useMemo(() => orgs.filter((org) => org.isActive).length, [orgs]);
  const deactivatedCount = orgs.length - activeCount;

  const filtered = useMemo(() => {
    const lq = q.toLowerCase();
    return orgs.filter((org) => {
      if (org.isActive !== (view === "active")) return false;
      if (lq && !org.name.toLowerCase().includes(lq) && !org.slug.toLowerCase().includes(lq)) return false;
      if (statusFilter !== "all" && platformStatus(org) !== statusFilter) return false;
      if (planFilter !== "all" && org.plan !== planFilter) return false;
      return true;
    });
  }, [orgs, q, statusFilter, planFilter, view]);
  const inView = view === "active" ? activeCount : deactivatedCount;

  const hasFilter = q !== "" || statusFilter !== "all" || planFilter !== "all";

  return (
    <div className="space-y-3">
      {/* ── Filter bar ── */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Businesses" className="inline-flex overflow-hidden xl:overflow-clip rounded-lg border border-[var(--line)] text-[0.8125rem] font-semibold">
          {([
            { key: "active", label: "Active", count: activeCount },
            { key: "deactivated", label: "Deactivated", count: deactivatedCount },
          ] as const).map((entry) => (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={view === entry.key}
              onClick={() => setView(entry.key)}
              className={`h-9 px-3 transition ${view === entry.key ? "bg-[var(--accent)]/15 text-[var(--ink)]" : "bg-[var(--panel-strong)] text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
            >
              {entry.label} <span className="tabular-nums text-[var(--ink-muted)]">{entry.count}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z" clipRule="evenodd"/>
          </svg>
          <input
            type="search"
            placeholder="Search by name or address…"
            aria-label="Search businesses"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={`${platformSelectClass} w-full pl-8`}
          />
        </div>
        <select
          aria-label="Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={platformSelectClass}
        >
          <option value="all">All statuses</option>
          <option value="FREE">{PLATFORM_STATUS_LABEL.FREE}</option>
          <option value="TRIALING">{PLATFORM_STATUS_LABEL.TRIALING}</option>
          <option value="ACTIVE">Active</option>
          <option value="PAST_DUE">Payment overdue</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          aria-label="Plan"
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          className={platformSelectClass}
        >
          <option value="all">All plans</option>
          <option value="STARTER">{planLabel("STARTER")}</option>
          <option value="STANDARD">{planLabel("STANDARD")}</option>
          <option value="GROWTH">{planLabel("GROWTH")}</option>
          <option value="PREMIUM">{planLabel("PREMIUM")}</option>
          <option value="ENTERPRISE">{planLabel("ENTERPRISE")}</option>
        </select>
        {hasFilter && (
          <button
            type="button"
            onClick={() => { setQ(""); setStatusFilter("all"); setPlanFilter("all"); }}
            className="text-[0.75rem] font-semibold text-[var(--ink-muted)] underline hover:text-[var(--ink)]"
          >
            Clear
          </button>
        )}
        <span className="ml-auto text-xs text-[var(--ink-muted)]">
          {hasFilter ? `${filtered.length} of ${inView}` : `${inView} ${view === "active" ? "active" : "deactivated"}`}
        </span>
      </div>

      {/* ── Table ── */}
      <DataTable stickyHeader
        rows={filtered}
        getRowKey={(org) => org.id}
        empty={
          hasFilter
            ? "No business matches these filters."
            : view === "deactivated"
              ? "No deactivated businesses. Deactivating one moves it here."
              : "No active businesses."
        }
        columns={[
          {
            key: "org",
            header: "Business",
            cell: (org) => (
              <Link href={PLATFORM_ROUTES.org(org.id)} className="group block">
                <p className="font-semibold text-[var(--ink)] group-hover:underline">{org.name}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">/{org.slug}</p>
              </Link>
            ),
          },
          {
            key: "plan",
            header: "Plan",
            cell: (org) => (
              <StatusBadge tone={toneFor(PLATFORM_PLAN_TONE, org.plan)}>{planLabel(org.plan)}</StatusBadge>
            ),
          },
          {
            key: "status",
            header: "Status",
            cell: (org) => (
              <StatusBadge tone={toneFor(PLATFORM_STATUS_TONE, platformStatus(org))}>{platformStatusLabel(org)}</StatusBadge>
            ),
          },
          {
            key: "users",
            header: "Users",
            align: "center",
            className: "mono text-[var(--ink-muted)]",
            cell: (org) => org._count.users,
          },
          {
            key: "activity",
            header: "Activity this month",
            align: "center",
            className: "mono text-[var(--ink-muted)]",
            cell: (org) => org.activity ?? "—",
          },
          {
            key: "trial",
            header: "Trial / Renews",
            headerClassName: "hidden lg:table-cell",
            className: "hidden lg:table-cell",
            cell: (org) =>
              org.plan === "STARTER" ? (
                <span className="text-[var(--ink-muted)]">—</span>
              ) : org.billingStatus === "TRIALING" ? (
                <TrialBadge trialEndsAt={org.trialEndsAt} />
              ) : (
                <span className="text-[var(--ink-muted)]">{fmt(org.planRenewsAt)}</span>
              ),
          },
          {
            key: "joined",
            header: "Joined",
            headerClassName: "hidden md:table-cell",
            className: "hidden text-[var(--ink-muted)] md:table-cell",
            cell: (org) => fmt(org.createdAt),
          },
        ]}
      />
    </div>
  );
}
