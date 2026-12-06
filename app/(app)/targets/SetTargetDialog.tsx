"use client";

import { useState, useTransition } from "react";
import type { TargetEntityType, TargetMetric, TargetPeriod } from "@prisma/client";

import { Modal, ModalHeader } from "@/components/ui/Modal";

import { setTarget } from "./actions";

type User = { id: string; name: string };
type Department = { id: string; name: string };
type Branch = { id: string; name: string };

type Props = {
  users: User[];
  departments: Department[];
  branches: Branch[];
  /** The opening button's look: the list toolbar sizes it for laptop and phone. */
  triggerClassName?: string;
};

const field =
  "input-base w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const hint = "mt-1 text-[0.75rem] text-[var(--ink-muted)]";
const star = <span className="text-red-500">*</span>;

const METRIC_LABELS: Record<TargetMetric, string> = {
  REVENUE: "Revenue",
  JOBS_COMPLETED: "Jobs finished",
  LEADS_CONVERTED: "Leads won",
  QUOTATIONS_SENT: "Quotations sent",
  POS_SALES: "POS sales",
  SALES_COUNT: "Number of sales",
  CUSTOMER_SATISFACTION: "Customer rating",
  RESPONSE_TIME_HOURS: "Hours to reply",
};

const PERIOD_LABELS: Record<TargetPeriod, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  ANNUAL: "Annual",
  YEARLY: "Yearly",
};

function defaultPeriodLabel(period: TargetPeriod): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const quarter = Math.ceil((now.getMonth() + 1) / 3);
  if (period === "MONTHLY") return `${year}-${month}`;
  if (period === "QUARTERLY") return `${year}-Q${quarter}`;
  if (period === "ANNUAL") return `${year}`;
  if (period === "WEEKLY") {
    const startOfYear = new Date(year, 0, 1);
    const weekNum = Math.ceil(((now.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getDay() + 1) / 7);
    return `${year}-W${String(weekNum).padStart(2, "0")}`;
  }
  return `${year}-${month}-${String(now.getDate()).padStart(2, "0")}`;
}

// Plain-English name for the current period, so a starter never types a coded
// label like "2026-Q2"; the machine label is still derived internally.
function friendlyPeriod(period: TargetPeriod): string {
  switch (period) {
    case "DAILY": return "today";
    case "WEEKLY": return "this week";
    case "MONTHLY": return "this month";
    case "QUARTERLY": return "this quarter";
    default: return "this year";
  }
}

export function SetTargetDialog({ users, departments, branches, triggerClassName }: Props) {
  const [open, setOpen] = useState(false);
  const [entityType, setEntityType] = useState<TargetEntityType>("USER");
  const [entityId, setEntityId] = useState("");
  const [metric, setMetric] = useState<TargetMetric>("REVENUE");
  const [period, setPeriod] = useState<TargetPeriod>("MONTHLY");
  const [periodLabel, setPeriodLabel] = useState(() => defaultPeriodLabel("MONTHLY"));
  const [targetValue, setTargetValue] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpen() {
    setEntityType("USER");
    setEntityId("");
    setMetric("REVENUE");
    setPeriod("MONTHLY");
    setPeriodLabel(defaultPeriodLabel("MONTHLY"));
    setTargetValue("");
    setNotes("");
    setError(null);
    setOpen(true);
  }

  function handleClose() {
    setOpen(false);
  }

  function handlePeriodChange(p: TargetPeriod) {
    setPeriod(p);
    setPeriodLabel(defaultPeriodLabel(p));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const value = parseFloat(targetValue);
    if (!entityId) {
      setError("Choose who the target is for.");
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a target above zero.");
      return;
    }
    if (!periodLabel.trim()) {
      setError("Choose how often the target runs.");
      return;
    }

    startTransition(async () => {
      try {
        await setTarget({
          entityType,
          userId: entityType === "USER" ? entityId : undefined,
          departmentId: entityType === "DEPARTMENT" ? entityId : undefined,
          branchId: entityType === "BRANCH" ? entityId : undefined,
          metric,
          period,
          periodLabel: periodLabel.trim(),
          targetValue: value,
          notes: notes.trim() || undefined,
        });
        setOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "The target could not be saved. Try again.");
      }
    });
  }

  const entityOptions =
    entityType === "USER"
      ? users
      : entityType === "DEPARTMENT"
        ? departments
        : branches;

  const whoLabel = entityType === "USER" ? "Person" : entityType === "DEPARTMENT" ? "Department" : "Branch";

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={triggerClassName ?? "btn-premium cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold"}
      >
        Set target
      </button>

      <Modal open={open} onClose={handleClose} size="md" ariaLabel="Set target">
        <ModalHeader title="Set target" onClose={handleClose} />

        <form onSubmit={handleSubmit} className="flex max-h-[75vh] flex-col gap-3 overflow-y-auto p-4">
          {error ? (
            <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-entityType" className={label}>Who it is for {star}</label>
              <select
                id="t-entityType"
                value={entityType}
                onChange={(e) => { setEntityType(e.target.value as TargetEntityType); setEntityId(""); }}
                className={field}
              >
                <option value="USER">A person</option>
                <option value="DEPARTMENT">A department</option>
                <option value="BRANCH">A branch</option>
              </select>
            </div>
            <div>
              <label htmlFor="t-entityId" className={label}>{whoLabel} {star}</label>
              <select
                id="t-entityId"
                value={entityId}
                onChange={(e) => setEntityId(e.target.value)}
                className={field}
                required
              >
                <option value="">Choose</option>
                {entityOptions.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="t-metric" className={label}>What is measured {star}</label>
            <select
              id="t-metric"
              value={metric}
              onChange={(e) => setMetric(e.target.value as TargetMetric)}
              className={field}
            >
              {(Object.keys(METRIC_LABELS) as TargetMetric[]).map((m) => (
                <option key={m} value={m}>{METRIC_LABELS[m]}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-period" className={label}>How often {star}</label>
              <select
                id="t-period"
                value={period}
                onChange={(e) => handlePeriodChange(e.target.value as TargetPeriod)}
                className={field}
              >
                {(Object.keys(PERIOD_LABELS) as TargetPeriod[]).map((p) => (
                  <option key={p} value={p}>{PERIOD_LABELS[p]}</option>
                ))}
              </select>
              <p className={hint}>Applies to {friendlyPeriod(period)} ({periodLabel})</p>
            </div>
            <div>
              <label htmlFor="t-targetValue" className={label}>Target to reach {star}</label>
              <input
                id="t-targetValue"
                type="number"
                min="0"
                step="any"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                className={`${field} text-right tabular-nums`}
                required
              />
              <p className={hint}>An amount of money or a count, to match what is measured.</p>
            </div>
          </div>

          {/* Notes are rarely needed; controlled state keeps the value while collapsed. */}
          <details className="rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer select-none px-3 py-2 text-[0.8125rem] font-medium text-[var(--ink)]">
              More: notes
            </summary>
            <div className="px-3 pb-3">
              <label htmlFor="t-notes" className={label}>Notes</label>
              <textarea
                id="t-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className={`${field} resize-none`}
              />
            </div>
          </details>

          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 rounded-lg border border-[var(--line)] py-2 text-sm font-medium text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="btn-premium flex-1 rounded-lg py-2 text-sm font-semibold disabled:opacity-60"
            >
              {isPending ? "Saving…" : "Save target"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
