// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FieldVisitStatus } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { formatEATDateTime } from "@/lib/date-eat";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type ActivityItem } from "@/components/record/RecordSummaryRail";
import { VisitActions } from "./VisitActions";

import { clientDisplayName } from "@/lib/client-name";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
const STATUS_LABELS: Record<FieldVisitStatus, string> = {
  SCHEDULED: "Scheduled",
  EN_ROUTE: "En Route",
  ARRIVED: "Arrived",
  COMPLETED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};


const TYPE_LABELS: Record<string, string> = {
  COLLECTION: "Collection",
  DELIVERY: "Delivery",
  ONSITE_REPAIR: "Onsite Repair",
  ASSESSMENT: "Assessment",
  FOLLOWUP: "Follow-up",
};

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 py-3 border-b border-[var(--line)] last:border-0 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-[var(--ink-muted)]">{label}</dt>
      <dd className="text-sm text-[var(--ink)] sm:col-span-2">{value ?? <span className="text-[var(--ink-muted)]">—</span>}</dd>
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
  const id = await recordId("fieldVisit", ref, orgId);

  const isManager = can.manageFieldVisits(user);
  const isFieldTech = can.recordFieldSignoffs(user);

  if (!isManager && !isFieldTech) {
    redirect("/");
  }

  const visit = await prisma.fieldVisit.findFirst({
    where: { id, orgId },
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
  }).catch(() => null);

  if (!visit) {
    notFound();
  }

  if (!isManager && visit.assignedToId !== user.id) {
    redirect("/field");
  }

  const canAct =
    isManager ||
    (isFieldTech && visit.assignedToId === user.id);

  const device = [visit.job?.brand, visit.job?.model].filter(Boolean).join(" ").trim();
  const activity: ActivityItem[] = [
    { label: "Scheduled", at: formatEATDateTime(visit.scheduledAt) },
    ...(visit.startedAt ? [{ label: "Started", at: formatEATDateTime(visit.startedAt) }] : []),
    ...(visit.completedAt ? [{ label: STATUS_LABELS[visit.status], at: formatEATDateTime(visit.completedAt) }] : []),
    ...(visit.signoffAt ? [{ label: `Signed off${visit.signoffName ? ` · ${visit.signoffName}` : ""}`, at: formatEATDateTime(visit.signoffAt) }] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <RecordAddress kind="fieldVisit" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/field"
        title={`${TYPE_LABELS[visit.type] ?? visit.type} Visit`}
        status={{ label: STATUS_LABELS[visit.status], tone: visit.status === "COMPLETED" ? "success" : visit.status === "CANCELLED" || visit.status === "FAILED" ? "danger" : visit.status === "EN_ROUTE" || visit.status === "ARRIVED" ? "warning" : "sky" }}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
      {canAct && !["COMPLETED", "FAILED", "CANCELLED"].includes(visit.status) && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
          <p className="mb-4 text-xs font-bold text-[var(--ink-muted)]">Actions</p>
          <VisitActions
            visitId={visit.id}
            status={visit.status}
            isManager={isManager}
            isFieldTech={isFieldTech}
            visitType={visit.type}
          />
        </div>
      )}

      {visit.job && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
          <p className="mb-3 text-xs font-bold text-[var(--ink-muted)]">Linked Job</p>
          <dl className="divide-y divide-[var(--line)]">
            <DetailRow
              label="Job Number"
              value={
                <Link href={`/jobs/${linkRef(visit.job.jobNumber, visit.job.id)}`} className="text-[var(--accent)] hover:underline">
                  {visit.job.jobNumber}
                </Link>
              }
            />
            <DetailRow label="Device" value={`${visit.job.brand} ${visit.job.model}`} />
            {isManager && visit.job.client && (
              <DetailRow label="Client" value={`${clientDisplayName(visit.job.client)} — ${visit.job.client.phone}`} />
            )}
          </dl>
        </div>
      )}

      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
        <p className="mb-3 text-xs font-bold text-[var(--ink-muted)]">Visit Details</p>
        <dl className="divide-y divide-[var(--line)]">
          <DetailRow label="Type" value={TYPE_LABELS[visit.type] ?? visit.type} />
          <DetailRow label="Assigned To" value={visit.assignedTo.name} />
          <DetailRow label="Scheduled By" value={visit.scheduledBy.name} />
          <DetailRow label="Scheduled At" value={formatEATDateTime(visit.scheduledAt)} />
          {visit.startedAt && (
            <DetailRow label="Started At" value={formatEATDateTime(visit.startedAt)} />
          )}
          {visit.completedAt && (
            <DetailRow label="Completed At" value={formatEATDateTime(visit.completedAt)} />
          )}
        </dl>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
        <p className="mb-3 text-xs font-bold text-[var(--ink-muted)]">Location & Contact</p>
        <dl className="divide-y divide-[var(--line)]">
          <DetailRow label="Address" value={visit.address} />
          {(visit.gpsLat && visit.gpsLng) && (
            <DetailRow
              label="GPS"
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
          <DetailRow label="Contact Name" value={visit.contactName} />
          <DetailRow label="Contact Phone" value={visit.contactPhone} />
        </dl>
      </div>

      {(visit.notes || visit.outcomeNotes || visit.signoffName) && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
          <p className="mb-3 text-xs font-bold text-[var(--ink-muted)]">Notes & Sign-off</p>
          <dl className="divide-y divide-[var(--line)]">
            {visit.notes && <DetailRow label="Notes" value={visit.notes} />}
            {visit.outcomeNotes && <DetailRow label="Outcome Notes" value={visit.outcomeNotes} />}
            {visit.signoffName && <DetailRow label="Signed Off By" value={visit.signoffName} />}
            {visit.signoffAt && <DetailRow label="Signed Off At" value={formatEATDateTime(visit.signoffAt)} />}
          </dl>
        </div>
      )}
        </div>

        <RecordSummaryRail
          headline={{ label: "Scheduled", value: formatEATDateTime(visit.scheduledAt) }}
          rows={[
            { label: "Type", value: TYPE_LABELS[visit.type] ?? visit.type },
            { label: "Assigned To", value: visit.assignedTo.name },
            { label: "Scheduled By", value: visit.scheduledBy.name },
            { label: "Status", value: STATUS_LABELS[visit.status] },
          ]}
          party={
            visit.contactName || visit.contactPhone || visit.address
              ? { title: "Contact", name: visit.contactName ?? "On-site contact", lines: [visit.contactPhone, visit.address] }
              : null
          }
          related={visit.job ? [{ label: visit.job.jobNumber, href: `/jobs/${linkRef(visit.job.jobNumber, visit.job.id)}`, sub: device || undefined }] : []}
          activity={activity}
        />
      </div>
    </div>
  );
}
