import { linkRef } from "@/lib/routing/short-ref";
import { getOrgModules } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { isJobOverdue } from "@/lib/jobs/overdue";

import type { BranchScope } from "./data";
import { DashboardHero, type PermissionUser } from "./shared";
import { loadOrgTrade, loadStatusWords } from "@/lib/trades/org-trade";
import { HomeTiles, WorkList, daysSince, deviceName, type WorkRow } from "./WorkList";
import { readFailed } from "@/lib/read-failed";

/** What the technician does next with a job in each status. */
const DIAGNOSE = ["RECEIVED", "DIAGNOSING"] as const;
const REPAIR = ["IN_REPAIR", "RETURNED_FROM_EXTERNAL"] as const;
const WAITING = [
  "WAITING_FOR_PARTS", "AWAITING_APPROVAL", "REFERRED",
  "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR",
] as const;
const OPEN = [...DIAGNOSE, ...REPAIR, ...WAITING, "READY_FOR_PICKUP"] as const;

const WAITING_ON: Record<string, string> = {
  WAITING_FOR_PARTS: "parts",
  AWAITING_APPROVAL: "client approval",
  REFERRED: "referral",
  PENDING_EXTERNAL_ASSIGNMENT: "external tech",
  ASSIGNED_ONE_TIME_EXTERNAL: "external tech",
  IN_EXTERNAL_REPAIR: "external repair",
};

/**
 * TECHNICIAN_INTERNAL home: the bench. The technician's own open jobs, split
 * by what they do next (diagnose, repair, or wait), oldest first so nothing
 * sits. No client contact details and no money: those live on the job for the
 * roles that need them. A technician who prices jobs also sees what is waiting
 * for a price.
 */
export async function TechBenchDashboard({
  userId,
  orgId,
  userName,
  permissionUser,
  branch = {},
}: {
  userId: string;
  orgId: string;
  userName: string;
  permissionUser: PermissionUser;
  branch?: BranchScope;
}) {
  const statusLabel = await loadStatusWords(orgId);
  // A trade (lib/trades) speaks of its work, not of repairs.
  const tradeJobs = orgId ? (await loadOrgTrade(orgId)).stages !== null : false;
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const canPrice = can.approveInvoices(permissionUser);

  const [jobs, finishedThisWeek, needsPricing, modules] = await Promise.all([
    prisma.job.findMany({
      where: { orgId, ...branch, assignedToId: userId, status: { in: [...OPEN] } },
      orderBy: { receivedAt: "asc" },
      take: 200,
      select: {
        id: true, jobNumber: true, status: true, brand: true, model: true,
        issueDescription: true, receivedAt: true, updatedAt: true,
        timelineMinMinutes: true, timelineMaxMinutes: true,
      },
    }),
    // Jobs this technician moved to ready (or straight to done) in the last week.
    prisma.jobStatusHistory.findMany({
      where: { orgId, changedById: userId, toStatus: { in: ["READY_FOR_PICKUP", "COMPLETED"] }, changedAt: { gte: weekAgo } },
      distinct: ["jobId"],
      select: { jobId: true },
    }).then((rows) => rows.length).catch(readFailed("(app)/dashboard/sections/TechBenchDashboard.tsx", 0)),
    canPrice
      ? prisma.job.count({ where: { orgId, ...branch, status: { in: ["AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP"] }, clientBill: null } })
      : Promise.resolve(0),
    getOrgModules(orgId).catch(() => new Set<string>()),
  ]);

  const has = (set: readonly string[]) => (status: string) => set.includes(status);
  const diagnose = jobs.filter((j) => has(DIAGNOSE)(j.status));
  const repair = jobs.filter((j) => has(REPAIR)(j.status));
  const waiting = jobs.filter((j) => has(WAITING)(j.status));
  const ready = jobs.filter((j) => j.status === "READY_FOR_PICKUP");
  // Overdue by the one rule (lib/jobs/overdue.ts): past the promised time, or
  // a week in the shop with no promise.
  const late = (j: (typeof jobs)[number]) => isJobOverdue(j, now);
  const stuck = jobs.filter(late).length;

  const row = (j: (typeof jobs)[number], right?: string): WorkRow => {
    const age = daysSince(j.receivedAt, now);
    return {
      key: j.id,
      href: `/jobs/${linkRef(j.jobNumber, j.id)}`,
      title: deviceName(j.brand, j.model, j.jobNumber),
      sub: `${j.jobNumber} · ${j.issueDescription.replace(/\s+/g, " ").slice(0, 90)}`,
      right: right ?? (statusLabel[j.status as keyof typeof statusLabel] ?? j.status),
      rightSub: age.days === 0 ? "in today" : `${age.label} in`,
      tone: late(j) ? "crit" : age.days >= 3 ? "warn" : null,
    };
  };

  const firstName = userName.split(" ")[0] || userName;
  const next = repair[0] ?? diagnose[0] ?? null;

  return (
    <div className="space-y-4">
      <DashboardHero
        title={`My bench · ${firstName}`}
        summary={
          jobs.length === 0
            ? "Nothing assigned to you right now."
            : `${diagnose.length} to diagnose · ${repair.length} to repair · ${waiting.length} waiting${stuck > 0 ? ` · ${stuck} overdue` : ""}`
        }
        primaryHref={next ? `/jobs/${linkRef(next.jobNumber, next.id)}` : "/jobs"}
        primaryLabel={next ? `Open next: ${next.jobNumber}` : "My jobs"}
        secondaryHref="/jobs"
        secondaryLabel="All my jobs"
        extraActions={modules.has("INVENTORY") ? [{ href: "/inventory", label: "Find a part" }] : undefined}
      />

      <HomeTiles
        tiles={[
          { label: tradeJobs ? "To check" : "To diagnose", value: diagnose.length, href: "/jobs?status=RECEIVED,DIAGNOSING", tone: diagnose.some(late) ? "crit" : null },
          { label: tradeJobs ? "Under way" : "To repair", value: repair.length, href: "/jobs?status=IN_REPAIR", tone: repair.some(late) ? "crit" : null },
          { label: "Waiting", value: waiting.length, href: "/jobs?status=WAITING_FOR_PARTS,AWAITING_APPROVAL", sub: "parts or approval" },
          canPrice
            ? { label: "Needs a price", value: needsPricing, href: "/jobs?pricing=needs&status=AWAITING_APPROVAL,IN_REPAIR,READY_FOR_PICKUP", tone: needsPricing > 0 ? "warn" : null }
            : { label: "Finished this week", value: finishedThisWeek, href: "/jobs?status=READY_FOR_PICKUP,COMPLETED", sub: `${ready.length} waiting for the client` },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <WorkList
            title={tradeJobs ? "Under way" : "Repair"}
            count={repair.length}
            rows={repair.slice(0, 6).map((j) => row(j))}
            href="/jobs?status=IN_REPAIR"
            empty={tradeJobs ? "Nothing under way on your bench." : "No approved repairs on your bench."}
          />
          <WorkList
            title={tradeJobs ? "To check" : "Diagnose"}
            count={diagnose.length}
            rows={diagnose.slice(0, 6).map((j) => row(j))}
            href="/jobs?status=RECEIVED,DIAGNOSING"
            empty={tradeJobs ? "Nothing waiting to be checked." : "Nothing waiting for a diagnosis."}
          />
        </div>
        <div className="min-w-0 space-y-4">
          <WorkList
            title="Waiting"
            count={waiting.length}
            rows={waiting.slice(0, 6).map((j) => ({ ...row(j, `on ${WAITING_ON[j.status] ?? "others"}`), tone: null }))}
            href="/jobs?status=WAITING_FOR_PARTS,AWAITING_APPROVAL"
            empty="Nothing held up."
          />
          <WorkList
            title="Ready for the client"
            count={ready.length}
            rows={ready.slice(0, 4).map((j) => ({ ...row(j, "Ready"), tone: "good" as const, rightSub: `ready ${daysSince(j.updatedAt, now).label === "today" ? "today" : `${daysSince(j.updatedAt, now).label}`}` }))}
            href="/jobs?status=READY_FOR_PICKUP"
            empty={finishedThisWeek > 0 ? `${finishedThisWeek} finished this week, all collected.` : "None waiting for collection."}
          />
        </div>
      </div>
    </div>
  );
}
