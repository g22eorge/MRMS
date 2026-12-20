import { eatDayStart, eatDateKey } from "@/lib/date-eat";
import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";

/**
 * How many campaign emails a business may send in a day (owner, 2026-12-20).
 *
 * Campaign emails from every business but Eagle Info go out from one shared
 * address on one sending account. Anyone can sign up for a free trial, import
 * clients and press Send, so with no limit one sign-up could mail thousands of
 * strangers, get that address blocked, and stop every business's invoices and
 * password resets with it. A paying business gets room for a real campaign; a
 * trial or the free plan gets enough to try the feature.
 */
export const CAMPAIGN_EMAILS_PER_DAY = { paying: 1_000, trial: 100 } as const;

export async function campaignEmailsLeftToday(orgId: string, now: Date = new Date()): Promise<{ left: number; limit: number }> {
  if (orgId === EIS_ORG_ID) return { left: Number.POSITIVE_INFINITY, limit: Number.POSITIVE_INFINITY };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, billingStatus: true, timezone: true } });
  const paying = Boolean(org && org.plan !== "STARTER" && (org.billingStatus === "ACTIVE" || org.billingStatus === "PAST_DUE"));
  const limit = paying ? CAMPAIGN_EMAILS_PER_DAY.paying : CAMPAIGN_EMAILS_PER_DAY.trial;
  const since = eatDayStart(eatDateKey(now, org?.timezone), org?.timezone) ?? new Date(now.getTime() - 86_400_000);
  const sent = await prisma.outboundMessage.count({
    where: { orgId, type: "CAMPAIGN_MESSAGE", channel: "EMAIL", createdAt: { gte: since } },
  });
  return { left: Math.max(0, limit - sent), limit };
}

export function campaignEmailLimitNote(limit: number): string {
  return `Your business has sent its ${limit.toLocaleString("en-GB")} campaign emails for today. The rest go out when you press Send tomorrow.`;
}
