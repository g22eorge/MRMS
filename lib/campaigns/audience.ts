/**
 * Finding the people a campaign group names, and adding them. The groups
 * themselves are described in lib/campaigns/audience-rules.ts.
 */
import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { OPEN_LEAD_STATUSES } from "@/lib/leads/score";
import { leadsMatching, monthsBefore, type Audience } from "@/lib/campaigns/audience-rules";

export * from "@/lib/campaigns/audience-rules";

/** A sale that still stands: not cancelled, and not wholly returned. */
const STANDING_SALE = { status: { notIn: ["VOID", "RETURNED"] } } satisfies Prisma.SaleWhereInput;

function clientWhere(audience: Extract<Audience, { kind: "clients" }>, now: Date): Prisma.ClientWhereInput {
  if (audience.pick === "all") return {};
  if (audience.pick === "happy") return { jobs: { some: { feedback: { rating: { gte: 4 } } } } };
  const since = monthsBefore(now, audience.months);
  if (audience.pick === "recent") {
    return { OR: [{ jobs: { some: { receivedAt: { gte: since } } } }, { sales: { some: { ...STANDING_SALE, createdAt: { gte: since } } } }] };
  }
  return {
    OR: [{ jobs: { some: {} } }, { sales: { some: STANDING_SALE } }],
    jobs: { none: { receivedAt: { gte: since } } },
    sales: { none: { ...STANDING_SALE, createdAt: { gte: since } } },
  };
}

export type AudienceMembers = { clientIds: string[]; leadIds: string[] };

/**
 * The leads a campaign may reach: its own branch's (owner 2026-12-08,
 * ADR-012). Clients are one list for the whole business. A campaign that is
 * not this business's reaches nobody.
 */
async function campaignLeadScope(orgId: string, campaignId: string): Promise<{ branchId: string } | null> {
  const campaign = await prisma.campaign.findFirst({ where: { id: campaignId, orgId }, select: { branchId: true } });
  return campaign ? { branchId: campaign.branchId } : null;
}

/**
 * The people in a group who can still be added to this campaign: in this
 * organisation, not opted out, and not on the campaign already.
 */
export async function audienceMembers(orgId: string, campaignId: string, audience: Audience, now = new Date()): Promise<AudienceMembers> {
  const leadScope = await campaignLeadScope(orgId, campaignId);
  if (!leadScope) return { clientIds: [], leadIds: [] };
  const onCampaign = await prisma.campaignContact.findMany({
    where: { campaignId, orgId },
    select: { leadId: true, clientId: true },
  });
  const takenLeads = new Set(onCampaign.map((c) => c.leadId));
  const takenClients = new Set(onCampaign.map((c) => c.clientId));
  const fresh = (ids: string[], taken: Set<string | null>) => ids.filter((id) => !taken.has(id));

  if (audience.kind === "hand") {
    const [clients, leads] = await Promise.all([
      audience.clientIds.length === 0
        ? []
        : prisma.client.findMany({ where: { orgId, id: { in: audience.clientIds }, campaignOptOutAt: null }, select: { id: true } }),
      audience.leadIds.length === 0
        ? []
        : prisma.lead.findMany({ where: { orgId, ...leadScope, id: { in: audience.leadIds }, campaignOptOutAt: null }, select: { id: true } }),
    ]);
    return { clientIds: fresh(clients.map((c) => c.id), takenClients), leadIds: fresh(leads.map((l) => l.id), takenLeads) };
  }

  if (audience.kind === "clients") {
    const clients = await prisma.client.findMany({
      where: { orgId, campaignOptOutAt: null, ...clientWhere(audience, now) },
      select: { id: true },
    });
    return { clientIds: fresh(clients.map((c) => c.id), takenClients), leadIds: [] };
  }

  const leads = await prisma.lead.findMany({
    where: {
      orgId,
      ...leadScope,
      campaignOptOutAt: null,
      status: audience.stage ?? { in: OPEN_LEAD_STATUSES },
      ...(audience.source ? { source: audience.source } : {}),
    },
    select: {
      id: true, status: true, source: true, estimatedValue: true, followUpAt: true, createdAt: true,
      activities: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const matching = leadsMatching(
    leads.map((lead) => ({ ...lead, lastActivityAt: lead.activities[0]?.createdAt ?? null })),
    audience,
    now,
  );
  return { clientIds: [], leadIds: fresh(matching.map((l) => l.id), takenLeads) };
}

/** Add a group to a campaign. Returns how many people were added. */
export async function addAudience(orgId: string, campaignId: string, audience: Audience, now = new Date()): Promise<number> {
  const { clientIds, leadIds } = await audienceMembers(orgId, campaignId, audience, now);
  const data = [
    ...clientIds.map((clientId) => ({ campaignId, orgId, clientId })),
    ...leadIds.map((leadId) => ({ campaignId, orgId, leadId })),
  ];
  if (data.length === 0) return 0;
  // Two people adding the same group at once: the second finds them taken.
  const created = await prisma.campaignContact.createMany({ data, skipDuplicates: true });
  return created.count;
}

export type PersonFound = { id: string; kind: "client" | "lead"; name: string; phone: string; note: "added" | "opted out" | null };

/** People whose name or number matches, for picking by hand. */
export async function findPeople(orgId: string, campaignId: string, query: string): Promise<PersonFound[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const leadScope = await campaignLeadScope(orgId, campaignId);
  if (!leadScope) return [];
  const match = { OR: [{ fullName: { contains: q, mode: "insensitive" as const } }, { phone: { contains: q } }] };
  const select = { id: true, fullName: true, phone: true, campaignOptOutAt: true, campaignContacts: { where: { campaignId }, select: { id: true }, take: 1 } };
  const [clients, leads] = await Promise.all([
    prisma.client.findMany({ where: { orgId, ...match }, select, orderBy: { fullName: "asc" }, take: 15 }),
    prisma.lead.findMany({ where: { orgId, ...leadScope, status: { in: OPEN_LEAD_STATUSES }, ...match }, select, orderBy: { fullName: "asc" }, take: 15 }),
  ]);
  const row = (kind: "client" | "lead") => (p: (typeof clients)[number]): PersonFound => ({
    id: p.id,
    kind,
    name: p.fullName,
    phone: p.phone,
    note: p.campaignContacts.length > 0 ? "added" : p.campaignOptOutAt ? "opted out" : null,
  });
  return [...clients.map(row("client")), ...leads.map(row("lead"))];
}
