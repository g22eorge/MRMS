"use client";

import { useState, useTransition } from "react";
import type { TargetEntityType, TargetMetric } from "@prisma/client";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { plainTargetPeriod, type ShownTargetPeriod } from "@/lib/targets/target-math";

import { setTarget } from "./actions";

type User = { id: string; name: string };
type Department = { id: string; name: string };
type Branch = { id: string; name: string };

type Props = {
  users: User[];
  departments: Department[];
  branches: Branch[];
  /** The tab and the month, quarter or year the page is showing: the form starts there. */
  period: ShownTargetPeriod;
  periodLabel: string;
  /** Today's month, quarter and year, for when "How often" is changed in the form. */
  currentPeriodLabels: Record<ShownTargetPeriod, string>;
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

// Only the periods the page has a tab for. A target saved as anything else
// could never be seen again.
const PERIOD_LABELS: Record<ShownTargetPeriod, string> = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  ANNUAL: "Annual",
};

export function SetTargetDialog({ users, departments, branches, period: shownPeriod, periodLabel: shownLabel, currentPeriodLabels, triggerClassName }: Props) {
  const [open, setOpen] = useState(false);
  const [entityType, setEntityType] = useState<TargetEntityType>("USER");
  const [entityId, setEntityId] = useState("");
  const [metric, setMetric] = useState<TargetMetric>("REVENUE");
  const [period, setPeriod] = useState<ShownTargetPeriod>(shownPeriod);
  const [periodLabel, setPeriodLabel] = useState(shownLabel);
  const [targetValue, setTargetValue] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpen() {
    setEntityType("USER");
    setEntityId("");
    setMetric("REVENUE");
    setPeriod(shownPeriod);
    setPeriodLabel(shownLabel);
    setTargetValue("");
    setNotes("");
    setError(null);
    setOpen(true);
  }

  function handleClose() {
    setOpen(false);
  }

  // Back on the kind of period the page shows, the form returns to the one
  // being looked at; any other kind starts at today's.
  function handlePeriodChange(p: ShownTargetPeriod) {
    setPeriod(p);
    setPeriodLabel(p === shownPeriod ? shownLabel : currentPeriodLabels[p]);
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
                onChange={(e) => handlePeriodChange(e.target.value as ShownTargetPeriod)}
                className={field}
              >
                {(Object.keys(PERIOD_LABELS) as ShownTargetPeriod[]).map((p) => (
                  <option key={p} value={p}>{PERIOD_LABELS[p]}</option>
                ))}
              </select>
              <p className={hint}>For {plainTargetPeriod(periodLabel)}</p>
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
