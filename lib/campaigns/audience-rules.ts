/**
 * Who a campaign goes to.
 *
 * A campaign used to take every lead or every client. Here a person chooses a
 * group: leads by how warm they are, their stage or where they came from;
 * clients by when they last came in or how they rated a job; or people picked
 * one by one. Whatever the group, two rules hold: a person who asked not to
 * get offers is never added, and nobody is added to the same campaign twice.
 *
 * This file is the choosing: pure, and safe to load in the browser. Finding
 * the people is lib/campaigns/audience.ts.
 */
import type { LeadSource, LeadStatus } from "@prisma/client";

import { OPEN_LEAD_STATUSES, leadScore, leadTemperature, type LeadTemperature } from "@/lib/leads/score";

export const AUDIENCE_MONTHS = [3, 6, 12] as const;
export type AudienceMonths = (typeof AUDIENCE_MONTHS)[number];

export const LEAD_SOURCES: LeadSource[] = ["WALK_IN", "REFERRAL", "PHONE", "SOCIAL_MEDIA", "WEBSITE", "OTHER"];
export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  WALK_IN: "Walk-in",
  REFERRAL: "Referral",
  PHONE: "Phone",
  SOCIAL_MEDIA: "Social media",
  WEBSITE: "Website",
  OTHER: "Other",
};
export const LEAD_STAGE_LABEL: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal sent",
  WON: "Won",
  LOST: "Lost",
  STALE: "Stale",
};
const TEMPERATURES: LeadTemperature[] = ["Hot", "Warm", "Cold"];

export type Audience =
  | { kind: "leads"; interest: LeadTemperature | null; stage: LeadStatus | null; source: LeadSource | null }
  | { kind: "clients"; pick: "all" }
  /** Had a job or bought something in the last few months. */
  | { kind: "clients"; pick: "recent"; months: AudienceMonths }
  /** Has been a customer, but not for the last few months. */
  | { kind: "clients"; pick: "quiet"; months: AudienceMonths }
  /** Rated a job 4 or 5. */
  | { kind: "clients"; pick: "happy" }
  | { kind: "hand"; clientIds: string[]; leadIds: string[] };

const MAX_HAND_PICKED = 500;

type Fields = { get(name: string): unknown; getAll(name: string): unknown[] };

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[]): T | null {
  return allowed.find((item) => String(item) === String(value ?? "")) ?? null;
}

/** The group a form asked for, or null when the form names none we know. */
export function parseAudience(form: Fields): Audience | null {
  const kind = form.get("kind");
  if (kind === "leads") {
    return {
      kind: "leads",
      interest: oneOf(form.get("interest"), TEMPERATURES),
      stage: oneOf(form.get("stage"), OPEN_LEAD_STATUSES),
      source: oneOf(form.get("source"), LEAD_SOURCES),
    };
  }
  if (kind === "clients") {
    const pick = oneOf(form.get("pick"), ["all", "recent", "quiet", "happy"] as const);
    if (pick === "all" || pick === "happy") return { kind: "clients", pick };
    if (pick === "recent" || pick === "quiet") {
      const months = oneOf(form.get("months"), AUDIENCE_MONTHS);
      return months ? { kind: "clients", pick, months } : null;
    }
    return null;
  }
  if (kind === "hand") {
    const ids = (name: string) => [...new Set(form.getAll(name).map(String).filter(Boolean))].slice(0, MAX_HAND_PICKED);
    const clientIds = ids("clientId");
    const leadIds = ids("leadId");
    return clientIds.length + leadIds.length > 0 ? { kind: "hand", clientIds, leadIds } : null;
  }
  return null;
}

/** The group in the words the page uses for it. */
export function audienceLabel(audience: Audience): string {
  if (audience.kind === "hand") {
    const n = audience.clientIds.length + audience.leadIds.length;
    return n === 1 ? "1 person picked by hand" : `${n} people picked by hand`;
  }
  if (audience.kind === "clients") {
    if (audience.pick === "all") return "All clients";
    if (audience.pick === "happy") return "Clients who rated a job 4 or 5";
    return audience.pick === "recent"
      ? `Clients who came in during the last ${audience.months} months`
      : `Clients not seen for ${audience.months} months`;
  }
  const parts = [
    audience.interest ? `${audience.interest.toLowerCase()} ` : "",
    "open leads",
    audience.stage ? ` at ${LEAD_STAGE_LABEL[audience.stage]}` : "",
    audience.source ? ` from ${LEAD_SOURCE_LABEL[audience.source]}` : "",
  ].join("");
  return parts.charAt(0).toUpperCase() + parts.slice(1);
}

/** The moment `months` calendar months before `now`. */
export function monthsBefore(now: Date, months: number): Date {
  const at = new Date(now);
  const day = at.getUTCDate();
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() - months);
  // The 31st of a month with 30 days is its last day, not the 1st of the next.
  const lastDay = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  at.setUTCDate(Math.min(day, lastDay));
  return at;
}

export type AudienceLead = {
  id: string;
  status: LeadStatus;
  source: LeadSource;
  estimatedValue: number | null;
  followUpAt: Date | null;
  createdAt: Date;
  lastActivityAt: Date | null;
};

/** The open leads a leads group takes, out of the ones given. */
export function leadsMatching(leads: AudienceLead[], audience: Extract<Audience, { kind: "leads" }>, now: Date): AudienceLead[] {
  return leads.filter((lead) => {
    if (!OPEN_LEAD_STATUSES.includes(lead.status)) return false;
    if (audience.stage && lead.status !== audience.stage) return false;
    if (audience.source && lead.source !== audience.source) return false;
    if (!audience.interest) return true;
    const score = leadScore(
      { status: lead.status, estimatedValue: lead.estimatedValue, lastTouchAt: lead.lastActivityAt ?? lead.createdAt, followUpAt: lead.followUpAt },
      now,
    );
    return leadTemperature(score) === audience.interest;
  });
}
