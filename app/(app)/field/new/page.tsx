// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { ScheduleVisitForm } from "./ScheduleVisitForm";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

const VISIT_TYPES = ["COLLECTION", "DELIVERY", "ONSITE_REPAIR", "ASSESSMENT", "FOLLOWUP"] as const;
type VisitType = (typeof VISIT_TYPES)[number];

/**
 * People a visit can be given to. Operations staff run collections and
 * deliveries, so they are here alongside field and external technicians;
 * before, only TECH_FIELD and TECHNICIAN_EXTERNAL could be picked.
 */
const ASSIGNABLE_ROLES = ["TECH_FIELD", "OPS", "OPERATIONS_MANAGER", "TECH_MANAGER", "MANAGER", "ADMIN", "TECHNICIAN_EXTERNAL"] as const;

export default async function ScheduleVisitPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string; type?: string; address?: string; contactName?: string; contactPhone?: string; notes?: string }>;
}) {
  const params = await searchParams;

  const { user, orgId } = await requireOrgSession();

  if (!can.manageFieldVisits(user)) {
    redirect("/field");
  }

  const [fieldUsers, recentJobs] = await Promise.all([
    prisma.user.findMany({
      where: {
        ...CAN_BE_GIVEN_WORK,
        orgId,
        role: { in: [...ASSIGNABLE_ROLES] },
      },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    prisma.job.findMany({
      where: {
        status: {
          notIn: [...FINISHED_JOB_STATUSES],
        },
        orgId,
        ...branchWhere(user),
      },
      select: { id: true, jobNumber: true, brand: true, model: true },
      orderBy: { receivedAt: "desc" },
      take: 100,
    }),
  ]);

  // Opened from a job or a pickup request: pre-fill what is already known so
  // the address and contact are not typed again.
  const linkedJob = params.jobId
    ? await prisma.job.findFirst({
        where: { id: params.jobId, orgId, ...branchWhere(user) },
        select: { id: true, jobNumber: true, brand: true, model: true, client: { select: { fullName: true, phone: true, address: true } } },
      })
    : null;
  const jobs = linkedJob && !recentJobs.some((j) => j.id === linkedJob.id)
    ? [{ id: linkedJob.id, jobNumber: linkedJob.jobNumber, brand: linkedJob.brand, model: linkedJob.model }, ...recentJobs]
    : recentJobs;
  const type = VISIT_TYPES.includes(params.type as VisitType) ? (params.type as VisitType) : undefined;
  const initial = {
    jobId: linkedJob?.id ?? "",
    type,
    address: params.address ?? linkedJob?.client?.address ?? "",
    contactName: params.contactName ?? linkedJob?.client?.fullName ?? "",
    contactPhone: params.contactPhone ?? linkedJob?.client?.phone ?? "",
    notes: params.notes ?? "",
  };
  const heading = type === "COLLECTION" ? "Schedule collection" : type === "DELIVERY" ? "Schedule delivery" : "Schedule visit";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        title={linkedJob ? `${heading} for job ${linkedJob.jobNumber}` : heading}
        actions={<Button href="/field" variant="secondary" size="sm">All visits</Button>}
      />

      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
        <ScheduleVisitForm users={fieldUsers} jobs={jobs} initial={initial} />
      </div>
    </div>
  );
}
