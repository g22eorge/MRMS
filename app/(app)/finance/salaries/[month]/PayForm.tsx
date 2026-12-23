"use client";

import { useState, useTransition } from "react";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { formatMoney } from "@/lib/currency";
import { calculatePay } from "@/lib/payroll/calculate";

import { field, label } from "../PersonFields";
import type { SalariesResult } from "../SalariesForm";

export type PayRow = {
  id: string; name: string; monthlyPay: number; paye: boolean; nssf: boolean; method: string;
  /** Advances still to come off. */
  owes: number;
  ticked: boolean;
};

type Typed = { on: boolean; basic: string; extra: string; note: string; advance: string; method: string };

const num = (value: string) => (value.trim() === "" ? 0 : Number(value));

/** One block per person: the figures worked out here are the ones the server records, or it refuses. */
export function PayForm({
  rows, month, monthName, today, currency, methods, action,
}: {
  rows: PayRow[];
  month: string;
  monthName: string;
  today: string;
  currency: string;
  methods: { value: string; label: string }[];
  action: (formData: FormData) => Promise<SalariesResult>;
}) {
  const money = (n: number) => formatMoney(n, currency);
  const work = (row: PayRow, t: Pick<Typed, "basic" | "extra" | "advance">) =>
    calculatePay({ month, basicPay: num(t.basic), extraPay: num(t.extra), paye: row.paye, nssf: row.nssf, advanceTaken: num(t.advance) });

  const [typed, setTyped] = useState<Record<string, Typed>>(() =>
    Object.fromEntries(rows.map((row) => {
      const basic = String(row.monthlyPay);
      const limit = work(row, { basic, extra: "", advance: "" }).advanceLimit;
      const advance = Math.min(row.owes, Math.max(0, limit));
      return [row.id, { on: row.ticked, basic, extra: "", note: "", advance: advance > 0 ? String(advance) : "", method: row.method }];
    })));
  const [paidAt, setPaidAt] = useState(today);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const change = (id: string, part: Partial<Typed>) => setTyped((all) => ({ ...all, [id]: { ...all[id], ...part } }));
  const problemWith = (row: PayRow): string | null => {
    const t = typed[row.id];
    if ([t.basic, t.extra, t.advance].some((v) => !(num(v) >= 0))) return "Check these amounts.";
    const pay = work(row, t);
    if (!(pay.gross > 0)) return "Enter their pay.";
    if (num(t.advance) > row.owes) return `They owe ${money(row.owes)} in advances.`;
    if (pay.net < 0) return "The advance is more than their pay.";
    return null;
  };

  const chosen = rows.filter((row) => typed[row.id].on);
  const blocked = chosen.some(problemWith);
  const total = Math.round(chosen.reduce((sum, row) => sum + work(row, typed[row.id]).net, 0) * 100) / 100;
  const people = chosen.length === 1 ? "1 person" : `${chosen.length} people`;

  const send = () => {
    setAsking(false);
    setError(null);
    const data = new FormData();
    data.set("month", month);
    data.set("paidAt", paidAt);
    data.set("total", String(total));
    data.set("lines", JSON.stringify(chosen.map((row) => {
      const t = typed[row.id];
      return { staffPayId: row.id, basicPay: num(t.basic), extraPay: num(t.extra), extraNote: t.note, advanceTaken: num(t.advance), method: t.method };
    })));
    start(async () => {
      const result = await action(data);
      if (result?.error) setError(result.error);
    });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setAsking(true);
      }}
    >
      {rows.map((row) => {
        const t = typed[row.id];
        const problem = t.on ? problemWith(row) : null;
        const pay = work(row, t);
        const off = [
          pay.paye > 0 ? `PAYE ${money(pay.paye)}` : null,
          row.nssf ? `NSSF ${money(pay.nssfEmployee)}, and ${money(pay.nssfEmployer)} from you` : null,
        ].filter(Boolean).join(". ");
        return (
          <fieldset key={row.id} aria-label={row.name} className="min-w-0 border-b border-[var(--line)] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <label className="flex min-w-0 items-center gap-2 text-[0.9375rem] font-semibold text-[var(--ink)]">
                <input type="checkbox" checked={t.on} onChange={(e) => change(row.id, { on: e.target.checked })} className="h-4 w-4 shrink-0 rounded" />
                <span className="[overflow-wrap:anywhere]">{row.name}</span>
              </label>
              <span className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{t.on && !problem ? money(pay.net) : t.on ? "" : "Not now"}</span>
            </div>
            {t.on ? (
              <>
                <div className="mt-2 grid grid-cols-2 items-end gap-3 xl:grid-cols-5">
                  <label className={label}>
                    Pay
                    <input type="number" min="0" step="0.01" required value={t.basic} onChange={(e) => change(row.id, { basic: e.target.value })} className={`mt-1 ${field} text-right`} />
                  </label>
                  <label className={label}>
                    Extra
                    <input type="number" min="0" step="0.01" value={t.extra} onChange={(e) => change(row.id, { extra: e.target.value })} className={`mt-1 ${field} text-right`} />
                  </label>
                  {num(t.extra) > 0 ? (
                    <label className={label}>
                      What the extra is for
                      <input maxLength={120} value={t.note} onChange={(e) => change(row.id, { note: e.target.value })} className={`mt-1 ${field}`} />
                    </label>
                  ) : null}
                  {row.owes > 0 ? (
                    <label className={label}>
                      Advance to take off
                      <input type="number" min="0" step="0.01" value={t.advance} onChange={(e) => change(row.id, { advance: e.target.value })} className={`mt-1 ${field} text-right`} />
                    </label>
                  ) : null}
                  <label className={label}>
                    How it was paid
                    <select value={t.method} onChange={(e) => change(row.id, { method: e.target.value })} className={`mt-1 ${field}`}>
                      {methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  </label>
                </div>
                {problem ? (
                  <p role="alert" className="mt-2 text-[0.75rem] font-medium text-red-600 dark:text-red-400">{problem}</p>
                ) : off ? (
                  <p className="mt-2 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{off}</p>
                ) : null}
              </>
            ) : null}
          </fieldset>
        );
      })}

      {error ? (
        <p role="alert" className="mx-4 mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">{error}</p>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
        <label className={label}>
          Paid on
          <input type="date" required max={today} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className={`mt-1 ${field}`} />
        </label>
        <button type="submit" disabled={pending || blocked || chosen.length === 0} className="btn-premium rounded-[10px] px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">
          {pending ? "Saving…" : `Record ${money(blocked ? 0 : total)} paid`}
        </button>
      </div>

      <ConfirmDialog
        open={asking}
        title={`Pay ${people} for ${monthName}?`}
        description={`${money(total)} goes into your expenses as paid. No money is sent: pay them yourself.`}
        confirmLabel="Record as paid"
        onConfirm={send}
        onCancel={() => setAsking(false)}
      />
    </form>
  );
}
