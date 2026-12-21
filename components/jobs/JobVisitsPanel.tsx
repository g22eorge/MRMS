import { shortId } from "@/lib/routing/short-ref";
import Link from "next/link";

import { formatEATDateTime } from "@/lib/date-eat";

export type JobVisit = {
  id: string;
  type: string;
  status: string;
  scheduledAt: Date;
  completedAt: Date | null;
  assignedTo: string | null;
  signoffName: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  COLLECTION: "Collection",
  DELIVERY: "Delivery",
  ONSITE_REPAIR: "On-site repair",
  ASSESSMENT: "Assessment",
  FOLLOWUP: "Follow-up",
};

const STATUS: Record<string, { label: string; tone: string }> = {
  SCHEDULED: { label: "Scheduled", tone: "text-[var(--ink-muted)]" },
  EN_ROUTE: { label: "On the way", tone: "text-amber-700 dark:text-amber-400" },
  ARRIVED: { label: "Arrived", tone: "text-amber-700 dark:text-amber-400" },
  COMPLETED: { label: "Done", tone: "text-emerald-700 dark:text-emerald-400" },
  FAILED: { label: "Failed", tone: "text-red-600 dark:text-red-400" },
  CANCELLED: { label: "Cancelled", tone: "text-[var(--ink-muted)]" },
};

/** Stages where the device may still need fetching, and where it is ready to go back. */
const COLLECT_STAGES = new Set(["RECEIVED", "DIAGNOSING"]);
const DELIVER_STAGES = new Set(["IN_REPAIR", "WAITING_FOR_PARTS", "READY_FOR_PICKUP", "AWAITING_APPROVAL"]);

/**
 * The job's collections and deliveries, on the job page, with the next one
 * one tap away. Scheduling opens the visit form pre-filled from the job's
 * client; completing a visit there writes back to this job.
 */
export function JobVisitsPanel({
  jobId,
  jobStatus,
  visits,
  canSchedule,
  onsiteLabel = "On-site repair",
  staged = false,
}: {
  /** A business with trade stages: a site visit, not a device collection. */
  staged?: boolean;
  /** A trade's name for on-site work; repair keeps "On-site repair". */
  onsiteLabel?: string;
  jobId: string;
  jobStatus: string;
  visits: JobVisit[];
  canSchedule: boolean;
}) {
  const open = visits.some((v) => ["SCHEDULED", "EN_ROUTE", "ARRIVED"].includes(v.status));
  const collected = visits.some((v) => v.type === "COLLECTION" && v.status === "COMPLETED");
  const showCollect = canSchedule && COLLECT_STAGES.has(jobStatus) && !collected;
  const showDeliver = canSchedule && DELIVER_STAGES.has(jobStatus);

  if (visits.length === 0 && !showCollect && !showDeliver) return null;

  return (
    <div className="dc-card p-4">
      <p className="mb-3 text-[0.625rem] font-bold text-[var(--ink-muted)]">{staged ? "Visits and delivery" : "Collection & delivery"}</p>

      {visits.length > 0 ? (
        <ul className="mb-3 divide-y divide-[var(--line)]/60">
          {visits.map((v) => {
            const st = STATUS[v.status] ?? { label: v.status, tone: "text-[var(--ink-muted)]" };
            return (
              <li key={v.id}>
                <Link href={`/field/${shortId(v.id)}`} className="flex items-start justify-between gap-3 py-2 transition hover:opacity-80">
                  <span className="min-w-0">
                    <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{v.type === "ONSITE_REPAIR" ? onsiteLabel : TYPE_LABEL[v.type] ?? v.type}</span>
                    <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">
                      {v.status === "COMPLETED" && v.completedAt
                        ? `${formatEATDateTime(v.completedAt)}${v.signoffName ? ` · ${v.type === "COLLECTION" ? "from" : "to"} ${v.signoffName}` : ""}`
                        : `${formatEATDateTime(v.scheduledAt)}${v.assignedTo ? ` · ${v.assignedTo}` : ""}`}
                    </span>
                  </span>
                  <span className={`shrink-0 text-[0.75rem] font-semibold ${st.tone}`}>{st.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-3 text-[0.75rem] text-[var(--ink-muted)]">
          {staged ? "No visit or delivery booked." : "No collection or delivery booked."}
        </p>
      )}

      {showCollect || showDeliver ? (
        <div className="flex flex-wrap gap-2">
          {showCollect ? (
            <Link
              href={staged ? `/field/new?jobId=${jobId}&type=ONSITE_REPAIR` : `/field/new?jobId=${jobId}&type=COLLECTION`}
              className={`rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold transition ${open ? "border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)]/50" : "btn-premium-secondary"}`}
            >
              {staged ? "Plan a site visit" : "Schedule collection"}
            </Link>
          ) : null}
          {showDeliver ? (
            <Link
              href={`/field/new?jobId=${jobId}&type=DELIVERY`}
              className={`rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold transition ${jobStatus === "READY_FOR_PICKUP" && !open ? "btn-premium-secondary" : "border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)]/50"}`}
            >
              Schedule delivery
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
