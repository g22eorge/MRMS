import type { LeadStatus } from "@prisma/client";

import type { DateRange } from "@/lib/date-ranges";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Each person's leads: how many sit at each open stage now, and how many they
 * won and lost in a period. A lead belongs to the person it is assigned to,
 * or to whoever added it when it is assigned to nobody (the same owner the
 * daily lead reminders use). Won is dated by `convertedAt`, lost by `closedAt`.
 */

export const OPEN_LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"] as const satisfies readonly LeadStatus[];
export type OpenLeadStage = (typeof OPEN_LEAD_STAGES)[number];

export const LEAD_STAGE_LABELS: Record<OpenLeadStage, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal sent",
};

export type LeadProgress = {
  open: Record<OpenLeadStage, number>;
  openTotal: number;
  won: number;
  lost: number;
};

export type LeadProgressByPerson = {
  people: Map<string, LeadProgress>;
  /** Won in the period across everyone, including leads that name nobody. */
  wonTotal: number;
};

const empty = (): LeadProgress => ({
  open: { NEW: 0, CONTACTED: 0, QUALIFIED: 0, PROPOSAL_SENT: 0 },
  openTotal: 0,
  won: 0,
  lost: 0,
});

export async function loadLeadProgressByPerson(params: {
  orgId: string;
  range: DateRange;
  /** Only leads of this branch. */
  branchId?: string;
  /** Only leads owned by these people. */
  userIds?: string[];
  db?: Db;
}): Promise<LeadProgressByPerson> {
  const { orgId, range } = params;
  const db = params.db ?? prisma;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const owners = params.userIds
    ? { OR: [{ assignedToId: { in: params.userIds } }, { assignedToId: null, createdById: { in: params.userIds } }] }
    : {};
  const within = { gte: range.start, lte: range.end };
  const select = { status: true, assignedToId: true, createdById: true } as const;

  const [open, won, lost] = await Promise.all([
    db.lead.findMany({ where: { orgId, ...branch, ...owners, status: { in: [...OPEN_LEAD_STAGES] } }, select }),
    db.lead.findMany({ where: { orgId, ...branch, ...owners, status: "WON", convertedAt: within }, select }),
    db.lead.findMany({ where: { orgId, ...branch, ...owners, status: "LOST", closedAt: within }, select }),
  ]);

  const people = new Map<string, LeadProgress>();
  const rowFor = (lead: { assignedToId: string | null; createdById: string | null }) => {
    const owner = lead.assignedToId ?? lead.createdById;
    if (!owner) return null;
    const row = people.get(owner) ?? empty();
    people.set(owner, row);
    return row;
  };
  for (const lead of open) {
    const row = rowFor(lead);
    if (!row) continue;
    row.open[lead.status as OpenLeadStage] += 1;
    row.openTotal += 1;
  }
  for (const lead of won) {
    const row = rowFor(lead);
    if (row) row.won += 1;
  }
  for (const lead of lost) {
    const row = rowFor(lead);
    if (row) row.lost += 1;
  }
  return { people, wonTotal: won.length };
}

export function emptyLeadProgress(): LeadProgress {
  return empty();
}
