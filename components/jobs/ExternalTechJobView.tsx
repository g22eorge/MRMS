"use client";

import { plainCode } from "@/lib/ui/plain-words";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { updateJobAction } from "@/app/(app)/jobs/[id]/actions";
import { formatEATDateTime } from "@/lib/date-eat";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
import { enumLabel } from "@/lib/labels";
import { techBillOpen } from "@/lib/jobs/lifecycle";

type ExternalJob = {
  id: string;
  jobNumber: string;
  status: string;
  updatedAt: string;
  clientApproved: boolean | null;
  approvalDate: string | null;
  deviceType: string;
  brand: string;
  model: string;
  serialOrImei: string | null;
  accessories: string | null;
  externalDiagnosis: string | null;
  partsNeeded: string | null;
  externalTechBill: number | null;
  repairTimeline: string | null;
  timelineMinMinutes: number | null;
  timelineMaxMinutes: number | null;
  timelineConfidence: "FIRM" | "ESTIMATED" | "PARTS_DEPENDENT" | null;
  timelineNote: string | null;
};

type Unit = "HOUR" | "DAY" | "WEEK";

// The unit a saved ETA was given in, so it reopens as it was saved: "2 days"
// used to reopen as "24-48 hours" and Save wrote the hours back (AL1d).
function savedUnit(min: number | null, max: number | null): Unit {
  const values = [min, max].filter((v): v is number => typeof v === "number" && v > 0);
  if (values.length === 0) return "HOUR";
  if (values.every((v) => v % (60 * 24 * 7) === 0)) return "WEEK";
  if (values.every((v) => v % (60 * 24) === 0)) return "DAY";
  return "HOUR";
}

function fromMinutes(value: number | null, unit: Unit) {
  if (!value) return "";
  const divisor = unit === "HOUR" ? 60 : unit === "DAY" ? 60 * 24 : 60 * 24 * 7;
  return String(Number((value / divisor).toFixed(2)));
}

export function ExternalTechJobView({
  job,
  returnTo,
}: {
  job: ExternalJob;
  returnTo: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const initialUnit = savedUnit(job.timelineMinMinutes, job.timelineMaxMinutes);
  const [unit, setUnit] = useState<Unit>(initialUnit);
  const [minValue, setMinValue] = useState(fromMinutes(job.timelineMinMinutes, initialUnit));
  const [maxValue, setMaxValue] = useState(fromMinutes(job.timelineMaxMinutes, initialUnit));
  // Theirs to revise until the estimate goes to the client (AL1b).
  const billOpen = techBillOpen(job.status);

  const timelinePreview = useMemo(() => {
    if (!minValue && !maxValue) return "No timeline selected";
    const min = minValue || maxValue;
    const max = maxValue || minValue;
    const label = unit.toLowerCase() + ((Number(max) > 1 || Number(min) > 1) ? "s" : "");
    return min === max ? `${min} ${label}` : `${min}-${max} ${label}`;
  }, [maxValue, minValue, unit]);

  const quickChips: Array<{ label: string; min: string; max: string; unit: Unit }> = [
    { label: "1-2h", min: "1", max: "2", unit: "HOUR" },
    { label: "3-4h", min: "3", max: "4", unit: "HOUR" },
    { label: "Same day", min: "1", max: "1", unit: "DAY" },
    { label: "1-2d", min: "1", max: "2", unit: "DAY" },
    { label: "3-5d", min: "3", max: "5", unit: "DAY" },
  ];
  const fieldClass =
    "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14";
  const labelClass = "mb-1 block text-xs font-medium text-[var(--ink-muted)]";

  return (
    <div className="min-w-0 space-y-4">
      <div className="dc-card overflow-hidden p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold">{docNo(job.jobNumber)}</h2>
          <span className="shrink-0 text-sm font-medium text-[var(--ink)]">{enumLabel(job.status)}</span>
        </div>
        {job.status === "IN_REPAIR" && job.clientApproved ? (
          <div className="mt-2 rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent)]">
            Client approved. You can proceed with repair now.
            {job.approvalDate ? ` Approved on ${formatEATDateTime(job.approvalDate)}.` : ""}
          </div>
        ) : null}
        {job.status === "AWAITING_APPROVAL" ? (
          <div className="mt-2 rounded-md border border-[var(--accent)] bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent)]">
            Awaiting client approval. Hold work until it&apos;s confirmed.
          </div>
        ) : null}
        <p className="text-sm text-[var(--ink-muted)] [overflow-wrap:anywhere]">
          {shownDeviceName(job.brand, job.model) || plainCode(job.deviceType)}
        </p>
        {job.serialOrImei ? <p className="mt-1 text-sm text-[var(--ink-muted)] [overflow-wrap:anywhere]">Serial or IMEI: {job.serialOrImei}</p> : null}
        {job.accessories ? <p className="text-sm text-[var(--ink-muted)] [overflow-wrap:anywhere]">Came with: {job.accessories}</p> : null}
      </div>

                  <form
        onSubmit={(event) => {
          event.preventDefault();
          // With the button pressed, so "Submit estimate" sends its next
          // status: without it the job never moved on (AL1a).
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const formData = new FormData(event.currentTarget, submitter instanceof HTMLButtonElement ? submitter : null);
          formData.set("jobId", job.id);
          formData.set("expectedUpdatedAt", job.updatedAt);
          startTransition(async () => {
            const res = await updateJobAction(formData);
            if (res.error) {
              toast.error(res.error);
              return;
            }
            toast.success(formData.get("nextStatus") === "AWAITING_APPROVAL" ? "Estimate sent" : "Saved");
            router.push(returnTo);
            router.refresh();
          });
        }}
        className="dc-card space-y-3 overflow-hidden p-4 [&_*]:min-w-0"
      >
        <h3 className="font-semibold">Your diagnosis</h3>
        <label className="block">
          <span className={labelClass}>What is wrong</span>
          <textarea
            name="externalDiagnosis"
            defaultValue={job.externalDiagnosis ?? ""}
            className="min-h-24 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
          />
        </label>
        <label className="block">
          <span className={labelClass}>Parts needed</span>
          <textarea
            name="partsNeeded"
            defaultValue={job.partsNeeded ?? ""}
            className="min-h-24 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
          />
        </label>
        <label className="block">
          <span className={labelClass}>Your fee</span>
          {billOpen ? (
            <input
              name="externalTechBill"
              type="number"
              step="0.01"
              min="0"
              defaultValue={job.externalTechBill ?? undefined}
              className={fieldClass}
            />
          ) : (
            <span className="block text-sm font-semibold tabular-nums text-[var(--ink)]">
              {job.externalTechBill != null ? job.externalTechBill.toLocaleString("en-GB") : "Not set"}
            </span>
          )}
        </label>

        <div className="space-y-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3">
          <p className="text-sm font-medium">How long it will take</p>
          <div className="flex flex-wrap gap-2">
            {quickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setUnit(chip.unit);
                  setMinValue(chip.min);
                  setMaxValue(chip.max);
                }}
                className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-xs transition hover:border-[var(--accent)]/50"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <input
              name="timelineMinValue"
              type="number"
              step="0.1"
              min="0"
              value={minValue}
              onChange={(event) => setMinValue(event.target.value)}
              placeholder="From"
              aria-label="From"
              className={fieldClass}
            />
            <input
              name="timelineMaxValue"
              type="number"
              step="0.1"
              min="0"
              value={maxValue}
              onChange={(event) => setMaxValue(event.target.value)}
              placeholder="To"
              aria-label="To"
              className={fieldClass}
            />
            <select
              name="timelineUnit"
              value={unit}
              onChange={(event) => setUnit(event.target.value as Unit)}
              aria-label="Unit"
              className={fieldClass}
            >
              <option value="HOUR">Hours</option>
              <option value="DAY">Days</option>
              <option value="WEEK">Weeks</option>
            </select>
          </div>

            <select
              name="timelineConfidence"
              defaultValue={job.timelineConfidence ?? "ESTIMATED"}
              aria-label="How sure"
              className={fieldClass}
            >
            <option value="FIRM">Firm</option>
            <option value="ESTIMATED">Estimated</option>
            <option value="PARTS_DEPENDENT">Parts dependent</option>
          </select>

            <textarea
              name="timelineNote"
              defaultValue={job.timelineNote ?? ""}
              placeholder="Reason for a delay"
              aria-label="Reason for a delay"
              className="min-h-20 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
            />

            <input type="hidden" name="repairTimeline" value={timelinePreview === "No timeline selected" ? "" : timelinePreview} />
            <p className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]">
              Ready in: <span className="font-medium">{timelinePreview}</span>
            </p>
          {job.repairTimeline ? (
            <p className="text-xs text-[var(--ink-muted)]">Saved: {job.repairTimeline}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
                    <button
            type="submit"
            disabled={isPending}
            className="btn-premium w-full whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] sm:w-auto sm:py-2 sm:text-sm"
          >
            {isPending ? "Saving..." : "Save"}
          </button>
          {job.status === "IN_EXTERNAL_REPAIR" || job.status === "REFERRED" ? (
            <button
              type="submit"
              name="nextStatus"
              value="AWAITING_APPROVAL"
              disabled={isPending}
              className="btn-premium-success w-full whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] disabled:opacity-60 sm:w-auto sm:py-2 sm:text-sm"
            >
              Submit estimate
            </button>
          ) : null}
          <a
            href={returnTo}
            className="btn-premium-secondary inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] sm:w-auto sm:py-2 sm:text-sm"
          >
            Cancel
          </a>
        </div>
      </form>
    </div>
  );
}
