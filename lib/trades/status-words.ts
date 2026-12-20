import { normalizeJobStatus, type JobStatus, type UiJobStatus } from "@/lib/job-status";

/**
 * The words a job's status is shown in, in one place (trade templates, step 1).
 *
 * Six staff screens each kept their own copy of these words, and the client
 * portal kept two more. They are gathered here so that a business's trade can
 * later choose its own words (a tailor's "Sewing", a printer's "Proof sent")
 * without editing every screen. Today every business is a repair business, so
 * each function returns exactly the words the screens showed before.
 *
 * Two audiences, kept apart on purpose: staff read the workshop's words
 * ("Ready for pickup"), clients read their own ("Ready for collection").
 */

/**
 * A business's trade key (lib/trades/templates.ts). Only repair reads status
 * words from here: other trades read their stage names, which come later.
 */
export type Trade = string;
export const DEFAULT_TRADE: Trade = "repair";

/** What staff read for each status on the job list, dashboard, reports and client page. */
const REPAIR_STAFF_WORDS: Record<UiJobStatus, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosing",
  REFERRED: "Sent to another technician",
  AWAITING_APPROVAL: "Awaiting approval",
  IN_REPAIR: "In repair",
  READY_FOR_PICKUP: "Ready for pickup",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

/**
 * What a client reads for each status in the portal, on the public status page
 * and in status messages. The staff app has more stages than a client needs.
 */
const REPAIR_CLIENT_WORDS: Record<JobStatus, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosis",
  REFERRED: "Referred to a specialist",
  PENDING_EXTERNAL_ASSIGNMENT: "Referred to a specialist",
  ASSIGNED_ONE_TIME_EXTERNAL: "With a specialist",
  IN_EXTERNAL_REPAIR: "With a specialist",
  RETURNED_FROM_EXTERNAL: "In repair",
  WAITING_FOR_PARTS: "Waiting for parts",
  AWAITING_APPROVAL: "Awaiting your approval",
  IN_REPAIR: "In repair",
  READY_FOR_PICKUP: "Ready for collection",
  DELIVERED: "Delivered",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

/**
 * What staff of a business with trade stages read for each status on lists and
 * charts: the phase its stages sit on, in plain words (lib/trades/templates.ts,
 * PHASE_LABEL). A job's own page names its stage.
 */
const PHASE_STAFF_WORDS: Record<UiJobStatus, string> = {
  RECEIVED: "Booked in",
  DIAGNOSING: "Checking",
  REFERRED: "With an outside partner",
  AWAITING_APPROVAL: "Waiting for client OK",
  IN_REPAIR: "Working",
  READY_FOR_PICKUP: "Ready",
  COMPLETED: "Handed over",
  CLOSED: "Cancelled",
};

/** The staff words for every simplified status, for filters and charts. */
export function staffStatusWords(trade: Trade = DEFAULT_TRADE): Record<UiJobStatus, string> {
  return trade === DEFAULT_TRADE ? REPAIR_STAFF_WORDS : PHASE_STAFF_WORDS;
}

/** The staff word for a stored status; legacy statuses read as their simplified stage. */
export function staffStatusLabel(status: JobStatus, trade: Trade = DEFAULT_TRADE): string {
  return staffStatusWords(trade)[normalizeJobStatus(status)];
}

/** The client words for every stored status. */
export function clientStatusWords(_trade: Trade = DEFAULT_TRADE): Record<JobStatus, string> {
  return REPAIR_CLIENT_WORDS;
}
