"use client";

/**
 * NewJournalEntryForm
 *
 * Client component that renders the new-entry form with a standard template
 * picker above it.  When the user selects one of the 12 pre-defined templates
 * the form is pre-populated with:
 *   • the canonical narration text
 *   • the debit / credit account lines (best match from their accounts, or blank)
 *   • the line memos (role label, e.g. "Rent Expense")
 *
 * The user still enters the amount(s) before saving as Draft.
 */

import { useState, useTransition } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { JOURNAL_TEMPLATES, type JournalTemplate } from "@/lib/journal-templates";

// Minimal shape needed from the COA query
type Account = { id: string; code: string; name: string; type: string };
import { eatDateKey } from "@/lib/date-eat";

type Line = {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
};

const EMPTY_LINE: Line = { accountId: "", debit: "", credit: "", description: "" };

// An entry needs two lines to balance, so the form starts with two; six
// blank rows made a simple entry look like a long form.
const MAX_LINES = 20;

function emptyLines(n = 2): Line[] {
  return Array.from({ length: n }, () => ({ ...EMPTY_LINE }));
}

/** Try to find the best matching account for a template line. */
function matchAccount(accounts: Account[], hints: string[], types: string[]): string {
  const lower = (s: string) => s.toLowerCase();
  for (const hint of hints) {
    for (const type of types) {
      const match = accounts.find(
        (a) => a.type === type && lower(a.name).includes(lower(hint)),
      );
      if (match) return match.id;
    }
  }
  // Fallback: first account of any matching type
  return accounts.find((a) => types.includes(a.type))?.id ?? "";
}

// ── Category order for the picker grid ─────────────────────────────────────

const CATEGORY_ORDER = [
  "Equity",
  "Trading",
  "Expenses",
  "Assets",
  "Receivables",
  "Payables",
  "Financing",
  "Adjustments",
];

function groupedTemplates(offered: readonly JournalTemplate[]) {
  const map = new Map<string, JournalTemplate[]>();
  for (const t of offered) {
    const arr = map.get(t.category) ?? [];
    arr.push(t);
    map.set(t.category, arr);
  }
  return CATEGORY_ORDER.flatMap((cat) =>
    map.has(cat) ? [{ category: cat, templates: map.get(cat)! }] : [],
  );
}

// ── Component ───────────────────────────────────────────────────────────────

type Props = {
  accounts: Account[];
  /** Whether to offer the ready-made salaries entry. */
  salaries: boolean;
  /** Server action – returns { ok: true } on success or { error: string } on failure. */
  createEntry: (fd: FormData) => Promise<{ ok?: boolean; error?: string } | undefined | void>;
  /** Called after a confirmed save, so a dialog holding the form can close. */
  onSaved?: () => void;
  /** Shows a quiet Cancel beside the save button. */
  onCancel?: () => void;
};

const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const inputClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const cellInputClass =
  "rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const star = <span className="text-red-600 dark:text-red-400">*</span>;

export function NewJournalEntryForm({ accounts, salaries, createEntry, onSaved, onCancel }: Props) {
  const offered = salaries ? JOURNAL_TEMPLATES : JOURNAL_TEMPLATES.filter((t) => t.id !== "salaries");
  const [showPicker, setShowPicker]   = useState(false);
  const [activeId,   setActiveId]     = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [date,        setDate]        = useState(eatDateKey());
  const [reference,   setReference]   = useState("");
  const [lines,       setLines]       = useState<Line[]>(emptyLines());
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending,   startTransition] = useTransition();

  // ── Template application ───────────────────────────────────────────────

  function applyTemplate(t: JournalTemplate) {
    setActiveId(t.id);
    setDescription(t.narration);
    setShowPicker(false);

    const next = emptyLines(Math.max(2, t.lines.length));
    t.lines.forEach((tl, i) => {
      if (i >= next.length) return;
      next[i] = {
        accountId:   matchAccount(accounts, tl.nameHints, tl.accountTypes),
        debit:       tl.side === "DR" ? "" : "",
        credit:      tl.side === "CR" ? "" : "",
        description: tl.role,
      };
    });
    setLines(next);
  }

  function clearTemplate() {
    setActiveId(null);
    setDescription("");
    setLines(emptyLines());
  }

  // ── Live balance totals ────────────────────────────────────────────────

  const totalDR = lines.reduce((s, l) => s + (parseFloat(l.debit)  || 0), 0);
  const totalCR = lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0);
  const balanced = totalDR > 0 && Math.abs(totalDR - totalCR) < 0.01;
  const hasAmounts = totalDR > 0 || totalCR > 0;

  // ── Line helpers ───────────────────────────────────────────────────────

  function setLine(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  // ── Submit ─────────────────────────────────────────────────────────────

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      setServerError(null);
      const result = await createEntry(fd);
      if (result && "error" in result && result.error) {
        setServerError(result.error);
        return; // keep the form intact so the user can fix it
      }
      // Reset only on confirmed success
      setActiveId(null);
      setDescription("");
      setDate(eatDateKey());
      setReference("");
      setLines(emptyLines());
      onSaved?.();
    });
  }

  // ── Active template label ─────────────────────────────────────────────

  const activeTpl = activeId ? JOURNAL_TEMPLATES.find((t) => t.id === activeId) : null;
  const groups = groupedTemplates(offered);

  const accountPicker = (line: Line, i: number, className: string) => (
    <select
      name={`lines[${i}][accountId]`}
      aria-label={`Account for line ${i + 1}`}
      value={line.accountId}
      onChange={(e) => setLine(i, { accountId: e.target.value })}
      className={`${cellInputClass} ${className}`}
    >
      <option value="">Choose an account</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.code} {a.name}
        </option>
      ))}
    </select>
  );
  const memoBox = (line: Line, i: number, className: string) => (
    <input
      aria-label={`Note for line ${i + 1}`}
      name={`lines[${i}][description]`}
      value={line.description}
      onChange={(e) => setLine(i, { description: e.target.value })}
      className={`${cellInputClass} ${className}`}
    />
  );
  const amountBox = (line: Line, i: number, side: "debit" | "credit", className: string) => (
    <input
      aria-label={`${side === "debit" ? "Debit" : "Credit"} for line ${i + 1}`}
      name={`lines[${i}][${side}]`}
      type="number"
      min="0"
      step="1"
      value={line[side]}
      onChange={(e) => setLine(i, side === "debit" ? { debit: e.target.value } : { credit: e.target.value })}
      className={`${cellInputClass} text-right tabular-nums ${className}`}
    />
  );
  const balanceTone = balanced ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400";

  return (
    <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4">

      {/* ── Template Picker toggle ──────────────────────────────────────── */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            className="rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
          >
            {showPicker ? "Hide ready-made entries" : `Start from a ready-made entry (${offered.length})`}
          </button>

          {activeTpl && (
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-[var(--accent)]/10 px-2.5 py-1 text-[0.8125rem] font-semibold text-[var(--accent)]">
                <span>{activeTpl.icon}</span>
                {activeTpl.title}
              </span>
              <button
                type="button"
                onClick={clearTemplate}
                className="text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* ── Template grid ────────────────────────────────────────────── */}
        {showPicker && (
          <div className="mt-3 space-y-3">
            {groups.map(({ category, templates }) => (
              <div key={category}>
                <p className="mb-1.5 text-[0.75rem] font-semibold text-[var(--ink-muted)]">
                  {category}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => applyTemplate(t)}
                      className={`rounded-xl border p-3 text-left transition-colors hover:border-[var(--accent)]/50 hover:bg-[var(--panel-strong)] ${
                        activeId === t.id
                          ? "border-[var(--accent)]/60 bg-[var(--accent)]/5"
                          : "border-[var(--line)] bg-[var(--panel)]"
                      }`}
                    >
                      <div className="mb-1.5 text-xl">{t.icon}</div>
                      <p className="text-xs font-semibold leading-snug text-[var(--ink)]">
                        {t.title}
                      </p>
                      <div className="mt-2 space-y-0.5">
                        {t.lines.map((line, i) => (
                          <p key={i} className="flex items-start gap-1 text-[0.75rem] leading-snug">
                            <span
                              className={`mt-px shrink-0 rounded px-1 py-px font-semibold ${
                                line.side === "DR"
                                  ? "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {line.side === "DR" ? "Debit" : "Credit"}
                            </span>
                            <span className="text-[var(--ink-muted)]">{line.role}</span>
                          </p>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Entry Form ────────────────────────────────────────────────────── */}
      <form onSubmit={handleSubmit} className="space-y-4">

        {/* Meta row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div>
            <label htmlFor="journal-1" className={labelClass}>
              Date {star}
            </label>
            <input id="journal-1"
              name="date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="journal-2" className={labelClass}>
              What this entry is for {star}
            </label>
            <input id="journal-2"
              name="description"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        {/* Lines table */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <p className="text-[0.8125rem] font-medium text-[var(--ink)]">
              Lines: debits must equal credits
            </p>
            {hasAmounts && (
              <span className={`text-[0.8125rem] font-semibold tabular-nums ${balanceTone}`}>
                {balanced ? "Balanced" : `Debit ${totalDR.toLocaleString()}, credit ${totalCR.toLocaleString()}`}
              </span>
            )}
          </div>

          <DataTable
            frameless
            dense
            className="overflow-hidden rounded-xl border border-[var(--line)]"
            rows={lines}
            getRowKey={(_line, i) => String(i)}
            empty="No lines yet."
            rowClassName={(line) => (line.accountId ? undefined : "opacity-60 focus-within:opacity-100")}
            columns={[
              {
                key: "account",
                header: <>Account {star}</>,
                headerClassName: "w-2/5",
                className: "w-2/5",
                cell: (line, i) => accountPicker(line, i, "w-full"),
              },
              {
                key: "memo",
                header: "Note",
                cell: (line, i) => memoBox(line, i, "w-full"),
              },
              {
                key: "debit",
                header: "Debit",
                align: "right",
                cell: (line, i) => amountBox(line, i, "debit", "w-28"),
              },
              {
                key: "credit",
                header: "Credit",
                align: "right",
                cell: (line, i) => amountBox(line, i, "credit", "w-28"),
              },
            ]}
            renderMobileCard={(line, i) => (
              <div className={`space-y-2 px-3 py-3 ${line.accountId ? "" : "opacity-60 focus-within:opacity-100"}`}>
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Account for line {i + 1}
                  {accountPicker(line, i, "mt-1 w-full")}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                    Debit
                    {amountBox(line, i, "debit", "mt-1 w-full")}
                  </label>
                  <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                    Credit
                    {amountBox(line, i, "credit", "mt-1 w-full")}
                  </label>
                </div>
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Note
                  {memoBox(line, i, "mt-1 w-full")}
                </label>
              </div>
            )}
            tableFooter={
              hasAmounts ? (
                <>
                  <tr>
                    <td
                      colSpan={2}
                      className="px-3 py-2 text-[0.75rem] font-semibold text-[var(--ink-muted)]"
                    >
                      Totals
                    </td>
                    <td className={`px-3 py-2 text-right font-bold tabular-nums ${balanceTone}`}>
                      {totalDR.toLocaleString()}
                    </td>
                    <td className={`px-3 py-2 text-right font-bold tabular-nums ${balanceTone}`}>
                      {totalCR.toLocaleString()}
                    </td>
                  </tr>
                  {!balanced && (
                    <tr>
                      <td colSpan={4} className="px-3 pb-2 text-right text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">
                        Difference: {Math.abs(totalDR - totalCR).toLocaleString()}. The entry cannot be saved until it balances.
                      </td>
                    </tr>
                  )}
                </>
              ) : undefined
            }
          />

          {/* The table foot is laptop only; a phone reads the totals here. */}
          {hasAmounts && !balanced ? (
            <p className="mt-2 text-[0.75rem] font-semibold text-amber-600 lg:hidden dark:text-amber-400">
              Difference: {Math.abs(totalDR - totalCR).toLocaleString()}. The entry cannot be saved until it balances.
            </p>
          ) : null}

          {lines.length < MAX_LINES ? (
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}
              className="mt-2 rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            >
              Add a line
            </button>
          ) : null}
        </div>

        <details className="rounded-lg border border-[var(--line)]">
          <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: reference</summary>
          <div className="border-t border-[var(--line)] p-3">
            <label htmlFor="journal-3" className={labelClass}>
              Reference, such as the number on the paper this entry comes from
            </label>
            <input id="journal-3"
              name="reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className={inputClass}
            />
          </div>
        </details>

        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          This saves a draft. Check it in the list, then post it from its menu.
        </p>

        {serverError && (
          <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-600 dark:text-red-400">
            {serverError}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-[10px] px-4 py-2 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            disabled={isPending}
            className="btn-premium rounded-[10px] px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-50"
          >
            {isPending ? "Saving…" : "Save draft"}
          </button>
        </div>
      </form>
    </div>
  );
}
