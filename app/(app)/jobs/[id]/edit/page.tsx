// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { notFound, redirect } from "next/navigation";

import { EditJobForm } from "@/components/jobs/EditJobForm";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { screenWordsFor } from "@/lib/trades/screen-words";

export default async function EditJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { id: ref } = await params;
  const { returnTo } = await searchParams;
  const { session, user, orgId } = await requireOrgSession();
  const id = await recordId("job", ref, orgId);

  // Always tenant-scoped by orgId; technicians are further limited to their own jobs.
  const where =
    user.role === "TECHNICIAN_EXTERNAL" || user.role === "TECHNICIAN_INTERNAL"
      ? { id, orgId, ...branchWhere(user), assignedToId: session.user.id }
      : { id, orgId, ...branchWhere(user) };

  const job = await prisma.job.findFirst({ where });

  if (!job) {
    notFound();
  }

  if (user.role === "TECHNICIAN_EXTERNAL" || user.role === "FRONT_DESK") {
    redirect(`/jobs/${id}`);
  }

  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") && !returnTo.startsWith("/\\")
      ? returnTo
      : `/jobs/${id}`;

  const orgTrade = await loadOrgTrade(orgId);
  const sw = screenWordsFor(orgTrade.template);
  const idField = orgTrade.template.identifierField;
  const identifierLabel = idField ? orgTrade.template.intakeFields?.find((f) => f.key === idField)?.label : undefined;

  return (
    <>
    <RecordAddress kind="job" id={id} orgId={orgId} />
    <EditJobForm
      job={{
        id: job.id,
        jobNumber: job.jobNumber,
        deviceType: job.deviceType,
        accessories: job.accessories,
        physicalNotes: job.physicalNotes,
        serviceType: job.serviceType ?? "HARDWARE",
        softwareLicenseAttested: Boolean(job.softwareLicenseAttested),
        brand: job.brand,
        model: job.model,
        serialOrImei: job.serialOrImei,
        technicianNotes: job.technicianNotes,
        issueDescription: job.issueDescription,
      }}
      returnTo={safeReturnTo}
      trade={sw.staged ? {
        item: sw.item,
        Worker: sw.Worker,
        identifierLabel,
        fields: orgTrade.template.intakeFields ?? [],
        answers: Object.fromEntries(
          Object.entries((job.intakeDetails ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === "string") as [string, string][],
        ),
      } : null}
    />
    </>
  );
}
