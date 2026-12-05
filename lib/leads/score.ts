/**
 * How likely a lead is to buy, from what is already recorded about it: how
 * far it has come, how recently anyone spoke to it, and whether its next
 * step is planned or overdue. Worked out when it is shown, so it is never
 * stale; the stored Lead.score column was never filled in.
 */
import type { LeadStatus } from "@prisma/client";

export type LeadTemperature = "Hot" | "Warm" | "Cold";

export type ScoredLead = {
  status: LeadStatus;
  estimatedValue: number | null;
  /** The last note, call, message or status change; else when it was created. */
  lastTouchAt: Date;
  followUpAt: Date | null;
};

const STAGE: Record<LeadStatus, number> = {
  NEW: 10,
  CONTACTED: 25,
  QUALIFIED: 40,
  PROPOSAL_SENT: 50,
  WON: 100,
  LOST: 0,
  STALE: 0,
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** 0 to 100. A closed lead is 100 if won and 0 otherwise. */
export function leadScore(lead: ScoredLead, now: Date): number {
  if (lead.status === "WON" || lead.status === "LOST" || lead.status === "STALE") return STAGE[lead.status];

  const quietDays = (now.getTime() - lead.lastTouchAt.getTime()) / DAY_MS;
  const recency = quietDays <= 3 ? 30 : quietDays <= 7 ? 20 : quietDays <= 14 ? 10 : 0;
  const value = lead.estimatedValue != null && lead.estimatedValue > 0 ? 10 : 0;
  const followUp = !lead.followUpAt ? 0 : lead.followUpAt.getTime() > now.getTime() ? 10 : -15;

  return Math.max(0, Math.min(100, STAGE[lead.status] + recency + value + followUp));
}

export function leadTemperature(score: number): LeadTemperature {
  return score >= 70 ? "Hot" : score >= 40 ? "Warm" : "Cold";
}

/** Open leads go stale after this many days with nothing recorded. */
export const STALE_AFTER_DAYS = 30;

export const OPEN_LEAD_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"];

/** One line for the bell: how many, and the first few names. */
export function followUpDigest(names: string[]): string {
  const shown = names.slice(0, 3).join(", ");
  const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
  return names.length === 1
    ? `${shown} is due a follow-up today.`
    : `${names.length} leads are due a follow-up today: ${shown}${more}.`;
}
