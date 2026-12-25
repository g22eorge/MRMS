/**
 * Where a client stands, by when they first and last came in.
 *
 * new     first came in within the last month
 * active  came in within the last 3 months, or has a job open now
 * quiet   last came in 3 to 6 months ago
 * lost    not in for 6 months or more
 *
 * The 3 months is the campaign group "Clients not seen for 3 months"
 * (lib/campaigns/audience-rules). A client who has never had a job or bought
 * anything has no stage: they are a contact, not a client gone quiet.
 */
import { monthsBefore } from "@/lib/campaigns/audience-rules";

export const CLIENT_STAGES = ["quiet", "lost", "new", "active"] as const;
export type ClientStage = (typeof CLIENT_STAGES)[number];

export const NEW_MONTHS = 1;
export const QUIET_MONTHS = 3;
export const LOST_MONTHS = 6;
const WEEK_MS = 7 * 86_400_000;

export type ClientVisits = {
  first: Date;
  last: Date;
  /** Jobs, sales and invoices raised without a job. */
  visits: number;
  hasOpenJob: boolean;
};

export function clientStage(v: ClientVisits, now: Date): ClientStage {
  if (v.first >= monthsBefore(now, NEW_MONTHS)) return "new";
  if (v.hasOpenJob || v.last >= monthsBefore(now, QUIET_MONTHS)) return "active";
  return v.last >= monthsBefore(now, LOST_MONTHS) ? "quiet" : "lost";
}

/** Passed the 3 month mark in the 7 days up to now. */
export function wentQuietThisWeek(v: ClientVisits, now: Date): boolean {
  return clientStage(v, now) === "quiet" && v.last >= monthsBefore(new Date(now.getTime() - WEEK_MS), QUIET_MONTHS);
}

export function firstCameThisWeek(v: ClientVisits, now: Date): boolean {
  return v.first.getTime() >= now.getTime() - WEEK_MS;
}

export function parseClientStage(value: string | null | undefined): ClientStage {
  return CLIENT_STAGES.find((stage) => stage === value) ?? "quiet";
}
