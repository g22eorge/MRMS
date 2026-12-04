"use client";

import { useState } from "react";
import Link from "next/link";

import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";

const TYPE_WORDS = { PO: "Order", BILL: "Bill", REQUEST: "Request", GRN: "Received" } as const;

export type SupplierActivityItem = {
  key: string;
  type: "PO" | "BILL" | "REQUEST" | "GRN";
  label: string;
  href: string;
  dateMs: number;
  dateLabel: string;
  status: string;
  tone: BadgeTone;
  amount?: string;
  sub?: string;
};

type Filter = "ALL" | "PO" | "BILL" | "REQUEST" | "GRN";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "PO", label: "POs" },
  { key: "BILL", label: "Bills" },
  { key: "REQUEST", label: "Requests" },
  { key: "GRN", label: "Goods received" },
];

/**
 * One unified activity feed for a supplier — replaces the four stacked tables
 * (POs, bills, requests, GRNs) with a single time-ordered list you filter by
 * type. Lead with the two real actions; everything else is history.
 */
export function SupplierActivityFeed({
  items,
  newPoHref,
  newBillHref,
}: {
  items: SupplierActivityItem[];
  newPoHref: string;
  newBillHref: string;
}) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const counts = items.reduce(
    (acc, item) => ((acc[item.type] = (acc[item.type] ?? 0) + 1), acc),
    {} as Record<string, number>,
  );
  const visible = filter === "ALL" ? items : items.filter((item) => item.type === filter);

  return (
    <section className="dc-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">History ({items.length})</p>
        <div className="flex gap-1.5">
          <Link href={newPoHref} className="rounded-md bg-[var(--accent)]/15 px-3 py-1 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/25">New PO</Link>
          <Link href={newBillHref} className="rounded-md bg-[var(--accent)]/15 px-3 py-1 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/25">New Bill</Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[var(--line)] px-4 py-2">
        {FILTERS.map(({ key, label }) => {
          const count = key === "ALL" ? items.length : counts[key] ?? 0;
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full border px-3 py-1 text-[0.75rem] font-semibold transition ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-[var(--line)] text-[var(--ink-muted)] hover:border-[var(--accent)]/30 hover:text-[var(--ink)]"
              }`}
            >
              {label} <span className="tabular-nums opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-[var(--ink-muted)]">No activity in this view yet.</p>
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {visible.map((item) => (
            <Link key={item.key} href={item.href} className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-[var(--panel-strong)]/40">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[var(--panel-strong)] px-1.5 py-0.5 text-[0.625rem] font-bold text-[var(--ink-muted)]">{TYPE_WORDS[item.type]}</span>
                  <span className="mono min-w-0 text-[0.8125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.label}</span>
                </div>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{item.dateLabel}{item.sub ? ` · ${item.sub}` : ""}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {item.amount ? <span className="text-[0.8125rem] font-bold tabular-nums text-[var(--ink)]">{item.amount}</span> : null}
                <StatusBadge tone={item.tone}>{item.status}</StatusBadge>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
