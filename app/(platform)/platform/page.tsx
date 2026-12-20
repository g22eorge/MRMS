import { cookies } from "next/headers";

import { ATTENTION_COOKIE, readClosed } from "@/lib/platform/attention-closed";
import { activityThisMonth } from "@/lib/platform/activity";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { getTotalRevenue, getMonthlyRevenue } from "@/lib/billing-events";
import { formatMoney } from "@/lib/currency";
import type { OrgModule } from "@prisma/client";

import { plural } from "@/lib/plural";
import { planLabel } from "@/lib/plan-labels";
import { ALL_MODULES, MODULE_LABELS, MODULE_MIN_PLAN, recommendPlanForModules } from "@/lib/module-catalog";
import { EIS_ORG_ID } from "@/lib/org";
import { loadMessageHealth, messageTrouble } from "@/lib/platform/message-health";
import { getEffectivePlanPrices } from "@/lib/plan-prices";
import { OrgTable } from "./OrgTable";
import type { OrgRow } from "./OrgTable";
import { PlanMix, PlatformOverview } from "./PlatformOverview";
import type { AttentionItem } from "./PlatformOverview";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function PlatformPage() {
  // The layout checks too, but a layout is not re-run on every request that
  // renders this page, so the page guards itself like its siblings.
  await requirePlatformAdmin();
  const [rawOrgs, totalRevenue, monthRevenue, planPrices, recentOrgIds, grants, errorsToday, messagesInTrouble, activity] = await Promise.all([
    prisma.organization.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, slug: true, plan: true, billingStatus: true,
        trialEndsAt: true, planRenewsAt: true, isActive: true, createdAt: true, deletionRequestedAt: true,
        _count: { select: { users: true } },
      },
    }).catch(() =>
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, slug: true, isActive: true, createdAt: true, _count: { select: { users: true } } },
      }).then((rows) => rows.map((r) => ({ ...r, plan: "STARTER" as const, billingStatus: "TRIALING" as const, trialEndsAt: null, planRenewsAt: null })))
    ),
    getTotalRevenue(),
    getMonthlyRevenue(),
    getEffectivePlanPrices().catch(() => ({} as Record<string, number>)),
    // Organisations with a session touched in the last seven days. Null when
    // the query fails, so the figure reads as unknown rather than as zero.
    prisma.$queryRaw<Array<{ orgId: string }>>`
      SELECT DISTINCT u."orgId" AS "orgId"
      FROM "Session" s
      JOIN "User" u ON u."id" = s."userId"
      WHERE s."updatedAt" >= ${new Date(Date.now() - 7 * 86_400_000)} AND u."orgId" IS NOT NULL
    `.then((rows) => rows.map((row) => row.orgId)).catch(readFailed("(platform)/platform/page.tsx", null)),
    prisma.orgModuleGrant.findMany({ select: { orgId: true, module: true } }).catch(readFailed("(platform)/platform/page.tsx", [])),
    prisma.errorEvent.aggregate({ where: { lastSeenAt: { gte: new Date(Date.now() - 86_400_000) } }, _sum: { count: true }, _max: { lastSeenAt: true } })
      .then((r) => ({ count: r._sum.count ?? 0, lastAt: r._max.lastSeenAt?.getTime() ?? null })).catch(() => ({ count: 0, lastAt: null })),
    loadMessageHealth().then(messageTrouble).catch((error) => {
      console.error("[platform] messages could not be checked:", error);
      return null;
    }),
    activityThisMonth().catch((error) => {
      console.error("[platform] activity could not be counted:", error);
      return null;
    }),
  ]);

  // Serialise dates so the client component receives plain objects
  const orgs: OrgRow[] = rawOrgs.map((o) => ({
    ...o,
    trialEndsAt: o.trialEndsAt ?? null,
    planRenewsAt: o.planRenewsAt ?? null,
    activity: activity ? activity.get(o.id) ?? 0 : null,
  }));

  // ── Derived stats ────────────────────────────────────────────────────────────
  // Everything on this page that counts or warns is about organisations that
  // are still switched on. A deactivated one keeps whatever billing status it
  // had, so it used to raise a "past due" alert nobody could act on and be
  // counted among paying customers. The table below still receives every
  // organisation and lists the deactivated ones under their own tab.
  const liveOrgs = orgs.filter((o) => o.isActive);
  const totalUsers  = liveOrgs.reduce((s, o) => s + o._count.users, 0);

  const now = Date.now();
  const DAY = 86_400_000;
  const trialEnd = (o: OrgRow) => (o.trialEndsAt ? new Date(o.trialEndsAt).getTime() : null);
  const daysBetween = (from: number, to: number) => Math.max(1, Math.ceil(Math.abs(to - from) / DAY));

  // Money. Recurring is what the plans of paying organisations add up to at
  // the prices in force; collected is what has actually been received.
  // The operator's own organisation is on Enterprise permanently and pays
  // nothing, so it is not a customer: it is left out of recurring revenue, the
  // paying count and the past-due list. It still counts as an organisation, a
  // plan and a source of activity everywhere else on the page.
  const customers = liveOrgs.filter((o) => o.id !== EIS_ORG_ID);
  const paying = customers.filter((o) => o.billingStatus === "ACTIVE" && o.plan !== "STARTER");
  const pastDueOrgs = customers.filter((o) => o.billingStatus === "PAST_DUE" && o.plan !== "STARTER");
  const priceOf = (plan: string) => planPrices[plan] ?? 0;
  const mrr = paying.reduce((sum, o) => sum + priceOf(o.plan), 0);
  const atRiskMrr = pastDueOrgs.reduce((sum, o) => sum + priceOf(o.plan), 0);

  // Trials: running, about to end, and ended without anyone deciding.
  const trialing = liveOrgs.filter((o) => o.billingStatus === "TRIALING" && o.plan !== "STARTER");
  const onFreePlan = liveOrgs.filter((o) => o.plan === "STARTER").length;
  const trialsExpired = trialing.filter((o) => { const end = trialEnd(o); return end !== null && end <= now; });
  const trialsRunning = trialing.filter((o) => { const end = trialEnd(o); return end !== null && end > now; });
  const trialsEndingSoon = trialsRunning.filter((o) => { const end = trialEnd(o); return end !== null && end - now < 7 * DAY; });

  const attention: AttentionItem[] = [
    ...pastDueOrgs.map((o) => ({
      id: o.id, name: o.name, tab: "billing" as const, rank: 0 as const, reason: "Payment overdue",
      since: o.planRenewsAt ? new Date(o.planRenewsAt).getTime() : null,
      detail: `${planLabel(o.plan)}, ${formatMoney(priceOf(o.plan))} a month`,
    })),
    ...trialsExpired.map((o) => ({
      id: o.id, name: o.name, tab: "billing" as const, rank: 1 as const, reason: "Trial ended", since: trialEnd(o),
      detail: `${plural(daysBetween(trialEnd(o) as number, now), "day")} ago, not converted or closed`,
    })),
    ...trialsEndingSoon.map((o) => ({
      id: o.id, name: o.name, tab: "billing" as const, rank: 2 as const, reason: "Trial ending", since: trialEnd(o),
      detail: `in ${plural(daysBetween(now, trialEnd(o) as number), "day")}`,
    })),
  ];

  // An organisation whose modules need a higher plan than the one it is on.
  // Nothing stops the two drifting apart (a plan changed here, or modules
  // carried over from an earlier arrangement), and until now nothing said so.
  const PLAN_RANK = ["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"];
  const modulesByOrg = new Map<string, OrgModule[]>();
  for (const grant of grants) modulesByOrg.set(grant.orgId, [...(modulesByOrg.get(grant.orgId) ?? []), grant.module]);
  for (const o of customers) {
    // No list means every module (loadOrgModuleList).
    const modules = modulesByOrg.get(o.id) ?? ALL_MODULES;
    const needed = recommendPlanForModules(modules);
    if (PLAN_RANK.indexOf(needed) <= PLAN_RANK.indexOf(o.plan)) continue;
    const above = modules.filter((m) => PLAN_RANK.indexOf(MODULE_MIN_PLAN[m]) > PLAN_RANK.indexOf(o.plan));
    attention.push({
      id: o.id, name: o.name, tab: "billing", rank: 2, minor: true, reason: "Plan below modules", since: above.join(","),
      detail: `On ${planLabel(o.plan)}; ${above.map((m) => MODULE_LABELS[m]).join(", ")} ${above.length === 1 ? "needs" : "need"} ${planLabel(needed)}`,
    });
  }

  // A workspace whose administrator asked for deletion. It is switched off,
  // so it is not among the live organisations above, but the 30 days the
  // privacy policy gives are running.
  for (const raw of rawOrgs) {
    const requested = "deletionRequestedAt" in raw ? (raw.deletionRequestedAt as Date | null) : null;
    if (!requested) continue;
    const daysLeft = 30 - Math.floor((now - new Date(requested).getTime()) / DAY);
    attention.push({
      id: raw.id, name: raw.name, tab: "settings", rank: daysLeft <= 7 ? 0 : 1, reason: "Deletion requested",
      // Closed early, it is shown again for the last week and once it is late.
      since: `${new Date(requested).getTime()}-${daysLeft > 7 ? "open" : daysLeft > 0 ? "last week" : "late"}`,
      detail: daysLeft > 0 ? `Delete within ${daysLeft} ${daysLeft === 1 ? "day" : "days"}, or reactivate to cancel` : "The 30 days have passed",
    });
  }

  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const newThisMonth = liveOrgs.filter((o) => new Date(o.createdAt).getTime() >= startOfMonth).length;
  const liveIds = new Set(liveOrgs.map((o) => o.id));
  const signedInThisWeek = recentOrgIds === null ? null : recentOrgIds.filter((id) => liveIds.has(id)).length;
  const planMix = (["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"] as const).map((plan) => ({
    plan,
    count: liveOrgs.filter((o) => o.plan === plan).length,
  }));

  return (
    <div className="space-y-4">

      <PlatformOverview
        attention={attention}
        mrr={mrr}
        payingCount={paying.length}
        atRiskMrr={atRiskMrr}
        collectedThisMonth={monthRevenue}
        collectedAllTime={totalRevenue}
        onFreePlan={onFreePlan}
        trialsRunning={trialsRunning.length}
        trialsEndingSoon={trialsEndingSoon.length}
        trialsExpired={trialsExpired.length}
        signedInThisWeek={signedInThisWeek}
        activeOrgCount={liveOrgs.length}
        totalUsers={totalUsers}
        newThisMonth={newThisMonth}
        errorsToday={errorsToday.count}
        lastErrorAt={errorsToday.lastAt}
        closed={readClosed((await cookies()).get(ATTENTION_COOKIE)?.value)}
        messagesInTrouble={messagesInTrouble}
      />

      {/* ── Business list (client component: search and filter) ── */}
      <OrgTable orgs={orgs} />

      <PlanMix planMix={planMix} />

    </div>
  );
}
