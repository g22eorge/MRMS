import { buildBusinessDataPack } from "@/lib/ai/business-metrics";
import { findingsFor } from "@/lib/ai/findings";
import { getAiSettings } from "@/lib/ai-governance";
import { getOrgAccess } from "@/lib/billing-access";
import { clientWeek, stagedClients } from "@/lib/clients/stages";
import { formatMoney } from "@/lib/currency";
import { eatDateKey, formatEATMediumDate } from "@/lib/date-eat";
import { previousDayRange } from "@/lib/date-ranges";
import { sendMorningSummary } from "@/lib/email";
import { getOrgModules } from "@/lib/module-access";
import { whatsAppTrouble } from "@/lib/notifications/whatsapp-renewal";
import { prisma } from "@/lib/prisma";
import { linkOriginForOrg } from "@/lib/org-links";
import { DEFAULT_ZONE } from "@/lib/zoned-time";

/** A business nobody has worked in for this long is not emailed every day. */
const QUIET_DAYS = 14;

/**
 * Yesterday's money and the three most pressing things (on Mondays also last
 * week's new and quiet clients), by email, to every
 * administrator of the business who has not turned it off.
 *
 * Skipped for a business that is read-only (deactivated, or its trial or plan
 * has ended), that nobody has used for two weeks, whose Reports or Ask Duukar
 * is switched off, or that has nothing to say. Each person is claimed for the
 * day before their email goes out, so a second run, or two at once, sends
 * nothing more; a claim is given back when the mail service refuses.
 */
export async function runMorningSummaryForOrg(orgId: string, now = new Date()): Promise<{ sent: number; failed: number }> {
  const none = { sent: 0, failed: 0 };
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { name: true, plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true, isActive: true },
  });
  if (!org || getOrgAccess(org).isSuspended) return none;

  const used = await prisma.auditLog.findFirst({
    where: { orgId, createdAt: { gte: new Date(now.getTime() - QUIET_DAYS * 86_400_000) } },
    select: { id: true },
  });
  if (!used) return none;

  const modules = (await getOrgModules(orgId)) as Set<string>;
  const settings = await getAiSettings(orgId);
  if (!modules.has("REPORTS") || !settings.aiEnabled || !settings.insightsEnabled) return none;

  const today = eatDateKey(now);
  const admins = await prisma.user.findMany({
    where: {
      orgId, role: "ADMIN", isActive: true, deletedAt: null,
      // No row means never changed, which is on.
      OR: [{ notificationPreferences: null }, { notificationPreferences: { notifyMorningSummary: true } }],
    },
    select: { id: true, name: true, email: true },
  });
  if (admins.length === 0) return none;

  // Everything as it stood when yesterday ended, so "today" in the figures is
  // yesterday, and on the 1st the month is the one just finished.
  const yesterday = previousDayRange(now);
  const data = await buildBusinessDataPack(orgId, yesterday.end, {});
  const closedMonth = today.endsWith("-01")
    ? new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: DEFAULT_ZONE }).format(yesterday.end)
    : undefined;
  const findings = findingsFor({ ...data, whatsAppTrouble: await whatsAppTrouble(orgId) }, modules, { role: "ADMIN", permissions: [] }, closedMonth).slice(0, 3);
  // On a Monday, the week's new clients and the ones who have stopped coming.
  const week = new Date(`${today}T12:00:00Z`).getUTCDay() === 1 ? clientWeek(await stagedClients(orgId, now), now) : null;
  const clients = week && week.newThisWeek + week.quietThisWeek > 0 ? week : undefined;
  if (data.today.collected === 0 && data.today.spent === 0 && findings.length === 0 && !clients) return none;

  const money = (n: number) => formatMoney(n, data.currency);
  const result = { sent: 0, failed: 0 };
  for (const admin of admins) {
    await prisma.notificationPreferences.upsert({ where: { userId: admin.id }, create: { userId: admin.id }, update: {} });
    const claimed = await prisma.notificationPreferences.updateMany({
      where: { userId: admin.id, notifyMorningSummary: true, OR: [{ morningSummarySentOn: null }, { morningSummarySentOn: { not: today } }] },
      data: { morningSummarySentOn: today },
    });
    if (claimed.count === 0) continue;

    const ok = await sendMorningSummary({
      to: admin.email,
      name: admin.name,
      orgName: org.name,
      day: formatEATMediumDate(yesterday.end),
      collected: money(data.today.collected),
      spent: money(data.today.spent),
      owed: money(data.finance.receivables),
      findings,
      clients,
      origin: linkOriginForOrg(orgId),
    });
    if (ok) result.sent += 1;
    else {
      result.failed += 1;
      await prisma.notificationPreferences.updateMany({ where: { userId: admin.id, morningSummarySentOn: today }, data: { morningSummarySentOn: null } });
    }
  }
  return result;
}
