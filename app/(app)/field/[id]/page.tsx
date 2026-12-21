// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { notFound, redirect } from "next/navigation";
import { FieldVisitStatus } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { formatEATDateTime } from "@/lib/date-eat";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type ActivityItem } from "@/components/record/RecordSummaryRail";
import { VisitActions } from "./VisitActions";

import { clientDisplayName } from "@/lib/client-name";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { readFailed } from "@/lib/read-failed";
const STATUS_LABELS: Record<FieldVisitStatus, string> = {
  SCHEDULED: "Scheduled",
  EN_ROUTE: "On the way",
  ARRIVED: "Arrived",
  COMPLETED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};


const TYPE_LABELS: Record<string, string> = {
  COLLECTION: "Collection",
  DELIVERY: "Delivery",
  ONSITE_REPAIR: "On-site repair",
  ASSESSMENT: "Assessment",
  FOLLOWUP: "Follow-up",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 px-4 py-2.5 sm:grid-cols-3 sm:gap-4">
      <dt className="text-[0.8125rem] text-[var(--ink-muted)]">{label}</dt>
      <dd className="text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere] sm:col-span-2">{value ?? <span className="text-[var(--ink-muted)]">—</span>}</dd>
    </div>
  );
}

export default async function FieldVisitDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: ref } = await params;
  const { user, orgId } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  const TYPES: Record<string, string> = sw.staged ? { ...TYPE_LABELS, ONSITE_REPAIR: "On-site work" } : TYPE_LABELS;
  const id = await recordId("fieldVisit", ref, orgId);

  const isManager = can.manageFieldVisits(user);
  const isFieldTech = can.recordFieldSignoffs(user);

  if (!isManager && !isFieldTech) {
    redirect("/");
  }

  // A visit of another branch is not found for a branch-limited person (ADR-012).
  const visit = await prisma.fieldVisit.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    include: {
      assignedTo: { select: { id: true, name: true, email: true } },
      scheduledBy: { select: { id: true, name: true } },
      job: {
        select: {
          id: true,
          jobNumber: true,
          brand: true,
          model: true,
          deviceType: true,
          ...(isManager ? { client: { select: { fullName: true, phone: true, organization: true } } } : {}),
        },
      },
    },
  }).catch(readFailed("(app)/field/[id]/page.tsx", null));

  if (!visit) {
    notFound();
  }

  if (!isManager && visit.assignedToId !== user.id) {
    redirect("/field");
  }

  const canAct =
    isManager ||
    (isFieldTech && visit.assignedToId === user.id);

  const device = shownDeviceName(visit.job?.brand, visit.job?.model);
  // What has happened to the visit, oldest first. The rail holds the facts;
  // this is the only place the times after scheduling are shown.
  const activity: ActivityItem[] = [
    { label: `Scheduled by ${visit.scheduledBy.name}`, at: formatEATDateTime(visit.scheduledAt) },
    ...(visit.startedAt ? [{ label: "Set off", at: formatEATDateTime(visit.startedAt) }] : []),
    ...(visit.completedAt ? [{ label: STATUS_LABELS[visit.status], at: formatEATDateTime(visit.completedAt) }] : []),
    ...(visit.signoffAt ? [{ label: visit.signoffName ? `Signed off by ${visit.signoffName}` : "Signed off", at: formatEATDateTime(visit.signoffAt) }] : []),
  ];
  const open = canAct && !["COMPLETED", "FAILED", "CANCELLED"].includes(visit.status);
  const actionProps = { visitId: visit.id, status: visit.status, isManager, isFieldTech, visitType: visit.type };

  return (
    <div className="space-y-4">
      <RecordAddress kind="fieldVisit" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/field"
        title={`${TYPES[visit.type] ?? visit.type} visit`}
        status={{ label: STATUS_LABELS[visit.status], tone: visit.status === "COMPLETED" ? "success" : visit.status === "CANCELLED" || visit.status === "FAILED" ? "danger" : visit.status === "EN_ROUTE" || visit.status === "ARRIVED" ? "warning" : "sky" }}
        primary={open ? <VisitActions {...actionProps} part="primary" /> : undefined}
        overflow={open && isManager ? <VisitActions {...actionProps} part="overflow" /> : undefined}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {open && visit.status === "ARRIVED" && (
            <div className={cardClass}>
              <p className={cardHead}>Sign off the visit</p>
              <div className="px-4 py-3">
                <VisitActions {...actionProps} part="signoff" />
              </div>
            </div>
          )}

          <div className={cardClass}>
            <p className={cardHead}>Where to go and who to ask for</p>
            <dl className="divide-y divide-[var(--line)]">
              <DetailRow label="Address" value={visit.address} />
              {(visit.gpsLat && visit.gpsLng) && (
                <DetailRow
                  label="Map position"
                  value={
                    <a
                      href={`https://www.google.com/maps?q=${visit.gpsLat},${visit.gpsLng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] hover:underline"
                    >
                      {visit.gpsLat.toFixed(5)}, {visit.gpsLng.toFixed(5)}
                    </a>
                  }
                />
              )}
              <DetailRow label="Contact name" value={visit.contactName} />
              <DetailRow label="Contact phone" value={visit.contactPhone} />
            </dl>
          </div>

          {(visit.notes || visit.outcomeNotes) && (
            <div className={cardClass}>
              <p className={cardHead}>Notes</p>
              <dl className="divide-y divide-[var(--line)]">
                {visit.notes && <DetailRow label="Before the visit" value={<span className="whitespace-pre-wrap">{visit.notes}</span>} />}
                {visit.outcomeNotes && <DetailRow label="What happened" value={<span className="whitespace-pre-wrap">{visit.outcomeNotes}</span>} />}
              </dl>
            </div>
          )}

          <div className={cardClass}>
            <p className={cardHead}>Activity</p>
            <ol className="flex flex-col gap-3 px-4 py-3">
              {activity.map((a, i) => (
                <li key={`${a.label}-${i}`} className="grid grid-cols-[10px_1fr] gap-2 text-[0.8125rem]">
                  <span className="mt-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                  <span>
                    <span className="font-medium text-[var(--ink)]">{a.label}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)]">{a.at}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Scheduled for", value: formatEATDateTime(visit.scheduledAt) }}
            rows={[
              { label: "Kind of visit", value: TYPES[visit.type] ?? visit.type },
              { label: sw.Worker, value: visit.assignedTo.name },
              { label: "Scheduled by", value: visit.scheduledBy.name },
            ]}
            party={
              isManager && visit.job?.client
                ? { title: "Client", name: clientDisplayName(visit.job.client), lines: [visit.job.client.phone] }
                : null
            }
            related={visit.job ? [{ label: visit.job.jobNumber, href: `/jobs/${linkRef(visit.job.jobNumber, visit.job.id)}`, sub: device || undefined }] : []}
          />
        </div>
      </div>
    </div>
  );
}
