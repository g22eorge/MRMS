"use client";

import { useState } from "react";
import Link from "next/link";

import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { docNo } from "@/lib/document-number-display";

const TYPE_WORDS = { PO: "Order", BILL: "Bill", REQUEST: "Request", GRN: "Goods received" } as const;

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
  { key: "PO", label: "Orders" },
  { key: "BILL", label: "Bills" },
  { key: "REQUEST", label: "Requests" },
  { key: "GRN", label: "Goods received" },
];

const quietLink = "text-[0.75rem] font-semibold text-[var(--ink-muted)] underline-offset-2 hover:text-[var(--ink)] hover:underline";

/**
 * One history for a supplier: orders, bills, requests and goods received in
 * a single list, newest first, with the same underline tabs as the list pages.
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
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">History</p>
        <div className="flex items-center gap-3">
          <Link href={newPoHref} className={quietLink}>New order</Link>
          <Link href={newBillHref} className={quietLink}>New bill</Link>
        </div>
      </div>

      <div role="tablist" aria-label="Show in history" className="flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
        {FILTERS.map(({ key, label }) => {
          const count = key === "ALL" ? items.length : counts[key] ?? 0;
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(key)}
              className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                active
                  ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {label}
              {count > 0 ? (
                <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <DataTable
        frameless
        dense
        rows={visible}
        getRowKey={(item) => item.key}
        empty="Nothing here yet."
        columns={[
          {
            key: "number",
            header: "Number",
            cell: (item) => (
              <>
                <Link href={item.href} className="mono block whitespace-nowrap font-semibold text-[var(--ink)] hover:underline">{docNo(item.label)}</Link>
                <span className="block text-[0.71875rem] text-[var(--ink-muted)]">{TYPE_WORDS[item.type]}</span>
              </>
            ),
          },
          { key: "date", header: "Date", className: "whitespace-nowrap", cell: (item) => item.dateLabel },
          {
            key: "details",
            header: "Details",
            headerClassName: "hidden 2xl:table-cell",
            className: "hidden min-w-[9rem] text-[var(--ink-muted)] 2xl:table-cell",
            cell: (item) => item.sub ?? "—",
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums",
            cell: (item) => item.amount ?? "—",
          },
          { key: "status", header: "Status", cell: (item) => <StatusBadge tone={item.tone}>{item.status}</StatusBadge> },
        ]}
        renderMobileCard={(item) => (
          <Link href={item.href} className="block px-4 py-3 active:bg-[var(--panel-strong)]/60">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                {TYPE_WORDS[item.type]} <span className="mono">{docNo(item.label)}</span>
              </p>
              {item.amount ? <p className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{item.amount}</p> : null}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
              <p className="min-w-0 text-[var(--ink-muted)]">{item.dateLabel}{item.sub ? `, ${item.sub}` : ""}</p>
              <span className="shrink-0"><StatusBadge tone={item.tone}>{item.status}</StatusBadge></span>
            </div>
          </Link>
        )}
      />
    </section>
  );
}
