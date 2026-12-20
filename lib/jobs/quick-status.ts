import type { Role } from "@prisma/client";

import type { JobStatus } from "@/lib/job-status";
import { checkJobMove } from "@/lib/jobs/lifecycle";
import { can } from "@/lib/permissions";
import { primaryNextStage } from "@/lib/trades/stage-moves";
import type { TradeStage } from "@/lib/trades/templates";

/**
 * The one-click "next step" offered on a row of the job list.
 *
 * Only moves that need nothing typed are offered; everything else (pricing,
 * approval, referral, closing) happens on the job page. The move itself goes
 * through the job page's own status action, so the rules, notifications and
 * status history are the same either way. This only decides which button,
 * if any, a row shows, and the server action checks it again before acting.
 */

export type QuickMove = {
  from: JobStatus;
  to: JobStatus;
  /** Button label. */
  label: string;
  /** Confirmation shown after it succeeds. */
  done: string;
};

const MOVES: QuickMove[] = [
  { from: "RECEIVED", to: "DIAGNOSING", label: "Start diagnosis", done: "Diagnosis started" },
  { from: "IN_REPAIR", to: "READY_FOR_PICKUP", label: "Mark ready", done: "Marked ready, client notified" },
  { from: "READY_FOR_PICKUP", to: "COMPLETED", label: "Collected", done: "Marked collected" },
];

export type QuickMoveJob = {
  status: JobStatus;
  clientBill?: number | null;
  clientPaid?: boolean | null;
  /** Owed on the job's invoice after credits and payments; null when unknown. */
  clientOwed?: number | null;
};

/** True when handing the device back leaves nothing to collect. */
export function nothingOwed(job: QuickMoveJob): boolean {
  if (typeof job.clientBill !== "number") return false; // completing needs a bill
  if (job.clientPaid === true || job.clientBill === 0) return true;
  return typeof job.clientOwed === "number" && job.clientOwed <= 0;
}

export function quickMoveFor(
  job: QuickMoveJob,
  user: { role: Role; permissions?: string[] },
): QuickMove | null {
  if (user.role === "TECHNICIAN_EXTERNAL") return null;
  const move = MOVES.find((m) => m.from === job.status);
  if (!move) return null;
  if (checkJobMove(move.from, move.to, user) !== null) return null;
  if (move.to === "DIAGNOSING" && !can.editDiagnosis(user)) return null;
  // Collecting with money still owed is a payment first: open the job.
  if (move.to === "COMPLETED" && !nothingOwed(job)) return null;
  return move;
}

/**
 * The same one-click next step for a business with trade stages: the next
 * stage, offered only where the repair list would offer a move between the
 * same statuses, or where the status stays the same (cutting to sewing).
 * Anything else (a quote, an approval) still happens on the job page.
 */
export function quickStageMoveFor(
  stages: readonly TradeStage[],
  job: QuickMoveJob & { stageKey?: string | null },
  user: { role: Role; permissions?: string[] },
): (QuickMove & { toStage: string }) | null {
  if (user.role === "TECHNICIAN_EXTERNAL") return null;
  const next = primaryNextStage(stages, { stageKey: job.stageKey ?? null, status: job.status }, user);
  if (!next) return null;
  const from = job.status;
  const to = next.phase as JobStatus;
  const sameStatus = from === to;
  if (!sameStatus && !MOVES.some((m) => m.from === from && m.to === to)) return null;
  if (!sameStatus && checkJobMove(from, to, user) !== null) return null;
  if (to === "DIAGNOSING" && !sameStatus && !can.editDiagnosis(user)) return null;
  if (to === "COMPLETED" && !nothingOwed(job)) return null;
  return { from, to, toStage: next.key, label: `Move to ${next.label}`, done: `Moved to ${next.label}` };
}
