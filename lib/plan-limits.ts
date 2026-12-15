/**
 * plan-limits.ts
 *
 * Defines per-plan quotas and runtime enforcement helpers.
 * All limit checks go through this file — never hard-code limits elsewhere.
 */

import { PLAN_LABEL } from "@/lib/plan-labels";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import { zoneOrDefault } from "@/lib/zoned-time";
import { OrgPlan } from "@prisma/client";
import { prisma, type Db, type TxClient } from "@/lib/prisma";

// ── Quota definitions ─────────────────────────────────────────────────────────

export type PlanLimits = {
  maxUsers: number;           // active users in the org (ADMIN, OPS, techs, etc.)
  maxJobsPerMonth: number;    // jobs created in the current calendar month
  maxParts: number;           // distinct SKUs in inventory
  maxBranches: number;
  maxSuppliers: number;
  maxSalesPerMonth: number;
  maxDocumentsPerMonth: number; // quotations and invoices raised by hand (see claimDocument)
  maxPurchaseOrdersPerMonth: number;
  maxRepairRequestsPerMonth: number;
  customBranding: boolean;    // can customise invoice/document branding
  inviteLinks: boolean;       // can generate invite links (vs manual create only)
};

export const PLAN_LIMITS: Record<OrgPlan, PlanLimits> = {
  STARTER: {
    maxUsers: 2,
    maxJobsPerMonth: 20,
    maxParts: 20,
    maxBranches: 1,
    maxSuppliers: 5,
    maxSalesPerMonth: 30,
    maxDocumentsPerMonth: 10,
    maxPurchaseOrdersPerMonth: 5,
    maxRepairRequestsPerMonth: 30,
    customBranding: false,
    inviteLinks: false,
  },
  STANDARD: {
    maxUsers: 5,
    maxJobsPerMonth: 100,
    maxParts: 100,
    maxBranches: 1,
    maxSuppliers: 25,
    maxSalesPerMonth: 200,
    maxDocumentsPerMonth: Infinity,
    maxPurchaseOrdersPerMonth: 30,
    maxRepairRequestsPerMonth: 200,
    customBranding: false,
    inviteLinks: true,
  },
  GROWTH: {
    maxUsers: 15,
    maxJobsPerMonth: 500,
    maxParts: 300,
    maxBranches: 3,
    maxSuppliers: 100,
    maxSalesPerMonth: 1000,
    maxDocumentsPerMonth: Infinity,
    maxPurchaseOrdersPerMonth: 200,
    maxRepairRequestsPerMonth: 1000,
    customBranding: true,
    inviteLinks: true,
  },
  PREMIUM: {
    maxUsers: 30,
    maxJobsPerMonth: 2000,
    maxParts: 1000,
    maxBranches: 8,
    maxSuppliers: 300,
    maxSalesPerMonth: 5000,
    maxDocumentsPerMonth: Infinity,
    maxPurchaseOrdersPerMonth: 500,
    maxRepairRequestsPerMonth: 5000,
    customBranding: true,
    inviteLinks: true,
  },
  ENTERPRISE: {
    maxUsers: Infinity,
    maxJobsPerMonth: Infinity,
    maxParts: Infinity,
    maxBranches: Infinity,
    maxSuppliers: Infinity,
    maxSalesPerMonth: Infinity,
    maxDocumentsPerMonth: Infinity,
    maxPurchaseOrdersPerMonth: Infinity,
    maxRepairRequestsPerMonth: Infinity,
    customBranding: true,
    inviteLinks: true,
  },
};

// Branded Duukar plan ladder — display names shown across billing, onboarding,
// and documents. Internal OrgPlan enum keys never change.
// One table, in lib/plan-labels.ts (dependency-free, so client components can
// read it too); this is the same object under the name older callers use.
export const PLAN_LABELS = PLAN_LABEL as Record<OrgPlan, string>;

export const UPGRADE_PLAN: Partial<Record<OrgPlan, OrgPlan>> = {
  STARTER:  "STANDARD",
  STANDARD: "GROWTH",
  GROWTH:   "PREMIUM",
  PREMIUM:  "ENTERPRISE",
};

// ── Runtime helpers ───────────────────────────────────────────────────────────

/** Fetch the org's current plan. Returns STARTER if org not found (safe default). */
export async function getOrgPlan(orgId: string): Promise<OrgPlan> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { plan: true },
  });
  return org?.plan ?? "STARTER";
}

/** Returns the limit object for a given org. */
export async function getLimitsForOrg(orgId: string): Promise<PlanLimits & { plan: OrgPlan }> {
  const plan = await getOrgPlan(orgId);
  return { ...PLAN_LIMITS[plan], plan };
}

// ── Specific limit checks ─────────────────────────────────────────────────────

export type LimitCheckResult =
  | { allowed: true }
  | { allowed: false; reason: string; limit: number; current: number; upgradeTo: OrgPlan | null };

/** Can this org create another active user (invite or direct create)? */
export async function checkUserLimit(orgId: string): Promise<LimitCheckResult> {
  const { plan, maxUsers } = await getLimitsForOrg(orgId);
  if (maxUsers === Infinity) return { allowed: true };

  const current = await prisma.user.count({
    where: { orgId, isActive: true },
  });

  if (current < maxUsers) return { allowed: true };

  return {
    allowed: false,
    reason: `Your ${PLAN_LABELS[plan]} plan allows up to ${maxUsers} active users. You've reached the limit.`,
    limit: maxUsers,
    current,
    upgradeTo: UPGRADE_PLAN[plan] ?? null,
  };
}

/** Jobs taken in this calendar month, by the organisation's own clock. */
export async function countJobsThisMonth(orgId: string): Promise<number> {
  const monthStart = startOfMonthIn(new Date(), await loadOrgZone(orgId));
  return prisma.job.count({ where: { orgId, receivedAt: { gte: monthStart } } });
}

/** True from 80% of a monthly limit, where the screens start to warn. Never for an unlimited plan. */
export const isNearLimit = (used: number, limit: number) => used >= limit * 0.8;

/** Can this org create another job this month? */
export async function checkJobLimit(orgId: string): Promise<LimitCheckResult> {
  const { plan, maxJobsPerMonth } = await getLimitsForOrg(orgId);
  if (maxJobsPerMonth === Infinity) return { allowed: true };

  const current = await countJobsThisMonth(orgId);

  if (current < maxJobsPerMonth) return { allowed: true };

  return {
    allowed: false,
    reason: `Your ${PLAN_LABELS[plan]} plan allows up to ${maxJobsPerMonth} jobs per month. You've used ${current} this month.`,
    limit: maxJobsPerMonth,
    current,
    upgradeTo: UPGRADE_PLAN[plan] ?? null,
  };
}

/** Can this org add another inventory item SKU? */
/** Room for `adding` more inventory items. */
export async function checkPartLimit(orgId: string, adding = 1): Promise<LimitCheckResult> {
  const { plan, maxParts } = await getLimitsForOrg(orgId);
  if (maxParts === Infinity) return { allowed: true };

  const current = await prisma.part.count({
    where: { orgId, isActive: true },
  });

  if (current + adding <= maxParts) return { allowed: true };

  return {
    allowed: false,
    reason: `Your ${PLAN_LABELS[plan]} plan allows up to ${maxParts} inventory items. You've reached the limit.`,
    limit: maxParts,
    current,
    upgradeTo: UPGRADE_PLAN[plan] ?? null,
  };
}

/**
 * Take one user seat, inside the caller's transaction.
 *
 * Every path that makes a user active in an organisation calls this first:
 * creating one, accepting an invite, reactivating one. It locks the
 * organisation row, so two of them at once queue instead of both reading
 * "one seat left"; the count and the write that follows are then one step.
 */
export async function claimSeat(tx: TxClient, orgId: string): Promise<LimitCheckResult> {
  const rows = await tx.$queryRaw<Array<{ plan: OrgPlan }>>`
    SELECT "plan" FROM "Organization" WHERE "id" = ${orgId} FOR UPDATE
  `;
  const plan = rows[0]?.plan ?? "STARTER";
  const { maxUsers } = PLAN_LIMITS[plan];
  if (maxUsers === Infinity) return { allowed: true };

  const current = await tx.user.count({ where: { orgId, isActive: true } });
  if (current < maxUsers) return { allowed: true };
  return {
    allowed: false,
    reason: `Your ${PLAN_LABELS[plan]} plan allows up to ${maxUsers} active users. You've reached the limit.`,
    limit: maxUsers,
    current,
    upgradeTo: UPGRADE_PLAN[plan] ?? null,
  };
}

// ── Quotations and invoices ──────────────────────────────────────────────────

/** What is written to the audit record when a document that counts is created. */
const DOCUMENT_CREATED = ["QUOTATION_CREATED", "INVOICE_CREATED", "RECURRING_INVOICE_ISSUED"];

/**
 * Quotations and invoices created in this calendar month, by the organisation's
 * own clock. Counted from the audit record, which is never deleted from, so
 * deleting or voiding a document does not give its place back. An invoice from
 * a job or a quotation writes none of these: the job or quotation counted.
 */
export async function countDocumentsThisMonth(orgId: string, db: Db | TxClient = prisma, zone?: string): Promise<number> {
  const monthStart = startOfMonthIn(new Date(), zone ?? (await loadOrgZone(orgId)));
  return db.systemAuditEvent.count({ where: { orgId, action: { in: DOCUMENT_CREATED }, createdAt: { gte: monthStart } } });
}

/** The plan has no room for another quotation or invoice. The message is for the person. */
export class DocumentLimitReached extends Error {}

/**
 * Take one document of the month's allowance, inside the transaction that
 * creates it. Throws `DocumentLimitReached` when there is none left.
 *
 * The caller must write one of DOCUMENT_CREATED in the same transaction. The
 * organisation row is locked first, so two at once cannot both be the last one.
 */
export async function claimDocument(tx: TxClient, orgId: string): Promise<void> {
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { plan: true } });
  if (PLAN_LIMITS[org?.plan ?? "STARTER"].maxDocumentsPerMonth === Infinity) return;

  // NO KEY: a row added earlier in the same transaction (a new client) already
  // holds a key-share lock here through its foreign key, and two of those
  // waiting for a full FOR UPDATE would wait for each other.
  const [locked] = await tx.$queryRaw<Array<{ plan: OrgPlan; timezone: string | null }>>`
    SELECT "plan", "timezone" FROM "Organization" WHERE "id" = ${orgId} FOR NO KEY UPDATE
  `;
  const plan = locked?.plan ?? "STARTER";
  const limit = PLAN_LIMITS[plan].maxDocumentsPerMonth;
  if (limit === Infinity) return;
  // The zone comes from the locked row: asking for it outside the transaction
  // would wait for a second connection while this one holds the lock.
  const used = await countDocumentsThisMonth(orgId, tx, zoneOrDefault(locked?.timezone));
  if (used < limit) return;
  throw new DocumentLimitReached(
    `Your ${PLAN_LABELS[plan]} plan allows ${limit} quotations and invoices a month, and you have used them all. Upgrade to add more now, or wait until next month.`,
  );
}

// ── The remaining advertised limits ──────────────────────────────────────────

export type CountedLimit = "branches" | "suppliers" | "salesPerMonth" | "purchaseOrdersPerMonth" | "repairRequestsPerMonth";

const COUNTED: Record<
  CountedLimit,
  { field: keyof PlanLimits; what: string; monthly: boolean; count: (orgId: string, monthStart: Date) => Promise<number> }
> = {
  branches: {
    field: "maxBranches", what: "branches", monthly: false,
    count: (orgId) => prisma.branch.count({ where: { orgId } }),
  },
  suppliers: {
    field: "maxSuppliers", what: "suppliers", monthly: false,
    count: (orgId) => prisma.supplier.count({ where: { orgId, isActive: true } }),
  },
  salesPerMonth: {
    field: "maxSalesPerMonth", what: "sales per month", monthly: true,
    count: (orgId, monthStart) => prisma.sale.count({ where: { orgId, createdAt: { gte: monthStart } } }),
  },
  purchaseOrdersPerMonth: {
    field: "maxPurchaseOrdersPerMonth", what: "purchase orders per month", monthly: true,
    count: (orgId, monthStart) => prisma.purchaseOrder.count({ where: { orgId, createdAt: { gte: monthStart } } }),
  },
  repairRequestsPerMonth: {
    field: "maxRepairRequestsPerMonth", what: "repair requests per month", monthly: true,
    count: (orgId, monthStart) => prisma.repairRequest.count({ where: { orgId, createdAt: { gte: monthStart } } }),
  },
};

/**
 * May this organisation add one more of `kind` under its plan?
 *
 * What an organisation already has above a limit stays; it cannot add more.
 * Unlimited plans (ENTERPRISE) return at once without counting.
 */
export async function checkPlanLimit(orgId: string, kind: CountedLimit): Promise<LimitCheckResult> {
  const limits = await getLimitsForOrg(orgId);
  const rule = COUNTED[kind];
  const limit = limits[rule.field] as number;
  if (limit === Infinity) return { allowed: true };

  const monthStart = rule.monthly ? startOfMonthIn(new Date(), await loadOrgZone(orgId)) : new Date(0);
  const current = await rule.count(orgId, monthStart);
  if (current < limit) return { allowed: true };

  return {
    allowed: false,
    reason: rule.monthly
      ? `Your ${PLAN_LABELS[limits.plan]} plan allows up to ${limit} ${rule.what}. You've used ${current} this month. Upgrade your plan to add more.`
      : `Your ${PLAN_LABELS[limits.plan]} plan allows up to ${limit} ${rule.what}. You've reached the limit. Upgrade your plan to add more.`,
    limit,
    current,
    upgradeTo: UPGRADE_PLAN[limits.plan] ?? null,
  };
}

/** Is this plan feature (custom branding, invite links) included for the organisation? */
export async function planIncludes(orgId: string, feature: "customBranding" | "inviteLinks"): Promise<boolean> {
  return (await getLimitsForOrg(orgId))[feature];
}
