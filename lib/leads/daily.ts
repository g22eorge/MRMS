/**
 * The daily pass over an organisation's leads: remind whoever owns each lead
 * that is due a follow-up, and mark as stale the open leads nobody has
 * touched in 30 days. Both used to depend on someone remembering to look.
 */
import { prisma } from "@/lib/prisma";
import { endOfDayIn, startOfDayIn } from "@/lib/date-ranges";
import { alertUsers } from "@/lib/notifications/staff-alerts";
import { loadOrgZone } from "@/lib/org-zone";
import { OPEN_LEAD_STATUSES, STALE_AFTER_DAYS, followUpDigest } from "@/lib/leads/score";

const DAY_MS = 24 * 60 * 60 * 1000;

export type LeadsDailyOutcome = { stale: number; reminded: number };

export async function runLeadsForOrg(orgId: string, now = new Date()): Promise<LeadsDailyOutcome> {
  const stale = await markQuietLeadsStale(orgId, now);
  const reminded = await remindFollowUps(orgId, now);
  return { stale, reminded };
}

/**
 * Stale: open, nothing recorded for 30 days, and no follow-up still ahead.
 * A lead with a date in the future is waiting on purpose, not forgotten.
 */
async function markQuietLeadsStale(orgId: string, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_AFTER_DAYS * DAY_MS);
  const quiet = await prisma.lead.findMany({
    where: {
      orgId,
      status: { in: OPEN_LEAD_STATUSES },
      // Quiet means nothing recorded, not "no row write": an opt-out reply or
      // a name tidy touches updatedAt without anyone working the lead (AN5).
      createdAt: { lt: cutoff },
      activities: { none: { createdAt: { gte: cutoff } } },
      OR: [{ followUpAt: null }, { followUpAt: { lt: now } }],
    },
    select: { id: true, assignedToId: true, createdById: true },
    take: 500,
  });

  let marked = 0;
  for (const lead of quiet) {
    // The status is part of the claim, so a lead someone moved a moment ago
    // is left alone.
    const changed = await prisma.lead.updateMany({
      where: { id: lead.id, orgId, status: { in: OPEN_LEAD_STATUSES }, activities: { none: { createdAt: { gte: cutoff } } } },
      data: { status: "STALE", closedAt: now, convertedAt: null, lostReason: null },
    });
    if (changed.count === 0) continue;
    marked += 1;
    // The history row needs a person; a lead with no owner and no creator
    // still goes stale, without one.
    const by = lead.assignedToId ?? lead.createdById;
    if (by) {
      await prisma.leadActivity
        .create({ data: { leadId: lead.id, userId: by, type: "STATUS_CHANGE", note: `Marked stale automatically: nothing recorded for ${STALE_AFTER_DAYS} days` } })
        .catch(() => null);
    }
  }
  return marked;
}

/** One note per person per day, however many leads are due. */
async function remindFollowUps(orgId: string, now: Date): Promise<number> {
  const zone = await loadOrgZone(orgId);
  const due = await prisma.lead.findMany({
    where: { orgId, status: { in: OPEN_LEAD_STATUSES }, followUpAt: { lte: endOfDayIn(now, zone) } },
    select: { fullName: true, assignedToId: true, createdById: true },
    orderBy: { followUpAt: "asc" },
    take: 500,
  });
  if (due.length === 0) return 0;

  // An owner who can no longer sign in counts as no owner (AN4).
  const owners = [...new Set(due.map((l) => l.assignedToId ?? l.createdById).filter((id): id is string => Boolean(id)))];
  const signedIn = new Set(
    (await prisma.user.findMany({ where: { orgId, id: { in: owners }, isActive: true }, select: { id: true } })).map((u) => u.id),
  );
  const byOwner = new Map<string, string[]>();
  const ownerless: string[] = [];
  for (const lead of due) {
    const owner = lead.assignedToId ?? lead.createdById;
    if (owner && signedIn.has(owner)) byOwner.set(owner, [...(byOwner.get(owner) ?? []), lead.fullName]);
    else ownerless.push(lead.fullName);
  }
  // A lead nobody owns is the administrators' to hand out.
  if (ownerless.length > 0) {
    const admins = await prisma.user.findMany({ where: { orgId, role: "ADMIN", isActive: true }, select: { id: true } });
    for (const admin of admins) byOwner.set(admin.id, [...(byOwner.get(admin.id) ?? []), ...ownerless]);
  }

  // Only people who can still sign in to this organisation.
  const active = await prisma.user.findMany({
    where: { orgId, id: { in: [...byOwner.keys()] }, isActive: true },
    select: { id: true },
  });
  const startOfDay = startOfDayIn(now, zone);
  let reminded = 0;
  for (const { id } of active) {
    const already = await prisma.notification.findFirst({
      where: { orgId, userId: id, type: "LEAD_FOLLOW_UP", createdAt: { gte: startOfDay } },
      select: { id: true },
    });
    if (already) continue;
    const sent = await alertUsers(orgId, [id], {
      type: "LEAD_FOLLOW_UP",
      title: "Leads to follow up",
      message: followUpDigest(byOwner.get(id) ?? []),
    }).catch(() => 0);
    reminded += sent;
  }
  return reminded;
}
