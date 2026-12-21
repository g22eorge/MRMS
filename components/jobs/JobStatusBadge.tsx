import { JobStatus, normalizeJobStatus } from "@/lib/job-status";

type StatusConfig = {
  dot: string;
  badge: string;
  strip: string;   // left-border color class for table rows
  label: string;
  help: string;
};

const statusConfig: Record<ReturnType<typeof normalizeJobStatus>, StatusConfig> = {
  RECEIVED: {
    dot: "bg-sky-400",
    badge: "border-sky-400/30 bg-sky-500/10 text-sky-700 dark:text-sky-400",
    strip: "bg-sky-400",
    label: "Received",
    help: "Job received, waiting to be worked on.",
  },
  DIAGNOSING: {
    dot: "bg-blue-500",
    badge: "border-blue-400/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
    strip: "bg-blue-400",
    label: "Diagnosing",
    help: "Technician is currently diagnosing the issue.",
  },
  REFERRED: {
    dot: "bg-slate-400",
    badge: "border-slate-400/30 bg-slate-500/10 text-slate-600 dark:text-slate-400",
    strip: "bg-slate-400",
    label: "Sent to another technician",
    help: "Job has been referred for external handling.",
  },
  AWAITING_APPROVAL: {
    dot: "bg-amber-400",
    badge: "border-amber-400/30 bg-amber-500/10 text-amber-800 dark:text-amber-400",
    strip: "bg-amber-400",
    label: "Awaiting",
    help: "Waiting for client approval to proceed.",
  },
  IN_REPAIR: {
    dot: "bg-emerald-500",
    badge: "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    strip: "bg-emerald-500",
    label: "In repair",
    help: "Repair is actively in progress.",
  },
  READY_FOR_PICKUP: {
    dot: "bg-[var(--accent)]",
    badge: "bg-[var(--accent)]/12 text-[#665214] dark:text-[var(--accent)]",
    strip: "bg-[var(--accent)]",
    label: "Ready",
    help: "Repair complete — ready for client pickup.",
  },
  COMPLETED: {
    // Soft, not solid: most rows in a list are completed, and a solid green
    // pill on each made the least interesting rows the loudest.
    dot: "bg-emerald-500",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    strip: "bg-emerald-500",
    label: "Completed",
    help: "Repair finished and device returned.",
  },
  CLOSED: {
    dot: "bg-[var(--ink)]/30",
    badge: "border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",
    strip: "bg-[var(--ink-muted)]/30",
    label: "Closed",
    help: "Job closed without successful repair.",
  },
};

/** `label`: a trade stage's name to show in place of the status word (lib/trades). */
export function JobStatusBadge({ status, label, staged }: { status: JobStatus; label?: string; staged?: boolean }) {
  const key = normalizeJobStatus(status);
  // A trade stage speaks for itself; the repair status's help would name repairs.
  const cfg = label
    ? { ...statusConfig[key], label, help: `Stage: ${label}.` }
    : staged
      ? { ...statusConfig[key], help: key === "CLOSED" ? "Job closed, not going ahead." : `Status: ${statusConfig[key].label}.` }
      : statusConfig[key];
  return (
    <span
      title={cfg.help}
      aria-label={label ? cfg.help : `${cfg.label}. ${cfg.help}`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.75rem] font-medium leading-tight ${cfg.badge}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

/** Returns the strip color bg class for a table row's left accent */
export function statusStripClass(status: JobStatus): string {
  return statusConfig[normalizeJobStatus(status)].strip;
}
