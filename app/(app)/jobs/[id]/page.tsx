// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { historyWithoutCosts } from "@/lib/jobs/history-costs";
import { JobClientVoice } from "@/components/jobs/JobClientVoice";
import { jobVatDefault } from "@/lib/commercial/vat";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";

import { ExternalTechJobView } from "@/components/jobs/ExternalTechJobView";
import { JobDetailTabs } from "@/components/jobs/JobDetailTabs";
import { SendAssessmentButton } from "@/components/jobs/SendAssessmentButton";
import { MoveJobPanel } from "@/components/jobs/MoveJobPanel";
import { JobPartsPanel } from "@/components/jobs/JobPartsPanel";
import { WarrantyClaimsPanel } from "@/components/jobs/WarrantyClaimsPanel";
import { staffReplyRepairMessageAction } from "./portal-message-actions";
import { canManageJobAssessment } from "./assessment-access";
import { generateAssessmentAction, updateAssessmentAction, publishAssessmentAction, deleteAssessmentAction, setWarrantyAction } from "./assessment-actions";
import { maySeePhotos, photosAllowed } from "@/lib/jobs/photo-access";
import { getClientBill, getExternalTechBill } from "@/lib/billing";
import { CREDIT_NOTE_AMOUNT_SELECT, sumCreditedBase } from "@/lib/commercial/amount-owed";
import { canViewJobDocumentTimeline } from "@/lib/documents/routes";
import { loadJobDocumentTimeline } from "@/lib/jobs/job-document-timeline";
import { can } from "@/lib/permissions";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { getOrgModules } from "@/lib/module-access";
import { JobVisitsPanel } from "@/components/jobs/JobVisitsPanel";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { clientDisplayName } from "@/lib/client-name";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { ShareButton } from "@/components/shared/ShareButton";
import { formatEATDate, formatEATDateTime } from "@/lib/date-eat";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";
import { branchWhere } from "@/lib/branches/scope";
import { readFailed } from "@/lib/read-failed";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { intakeAnswerRows } from "@/lib/trades/intake";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { currentStage } from "@/lib/trades/stage-moves";
import { readChecks } from "@/lib/trades/checklists";
import { approvingStageKeys, stageChecklist } from "@/lib/trades/stage-tools";
import { approvalStepFor } from "@/lib/trades/approval-step";
import { linkOriginForOrg } from "@/lib/org-links";
import { statusPathFor } from "@/lib/public-status-access";
import { TradeJobPanel } from "@/components/trades/TradeJobPanel";
import { readInsurerApproval } from "@/lib/trades/insurer";
import { loadOrgZone } from "@/lib/org-zone";
import { zonedParts } from "@/lib/zoned-time";
import { formatMoney } from "@/lib/currency";
import { passThroughTotal, readPassThrough } from "@/lib/trades/pass-through";
export default async function JobDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string; returnLabel?: string; tab?: string; error?: string }>;
}) {
  const { id: ref } = await params;
  const { returnTo, returnLabel, tab, error: jobError } = await searchParams;
  const { session, user, orgId, org } = await requireOrgSession();
  const id = await recordId("job", ref, orgId);
  // The business's trade stages (lib/trades); null for repair.
  const orgTrade = await loadOrgTrade(orgId);
  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") && !returnTo.startsWith("/\\")
      ? returnTo
      : "/jobs";

  const canOverseeExternal = user.permissions.includes("can_view_external_updates") || user.permissions.includes("can_view_external_quotes");
  const canAccessAllForPricing = can.approveInvoices(user);
  // A job of another branch is not found for someone limited to a branch
  // (ADR-012), exactly like a job of another business.
  const where =
    user.role === "TECHNICIAN_EXTERNAL" || (user.role === "TECHNICIAN_INTERNAL" && !canOverseeExternal && !canAccessAllForPricing)
      ? { id, orgId, ...branchWhere(user), assignedToId: session.user.id }
      : { id, orgId, ...branchWhere(user) };

  if (user.role === "TECHNICIAN_EXTERNAL") {
    const job = await prisma.job.findFirst({
      where,
      select: {
        id: true,
        jobNumber: true,
        status: true,
        updatedAt: true,
        clientApproved: true,
        approvalDate: true,
        deviceType: true,
        brand: true,
        model: true,
        serialOrImei: true,
        accessories: true,
        externalDiagnosis: true,
        partsNeeded: true,
        externalTechBill: true,
        repairTimeline: true,
        timelineMinMinutes: true,
        timelineMaxMinutes: true,
        timelineConfidence: true,
        timelineNote: true,
      },
    });

    if (!job) {
      notFound();
    }

    return (
      <ExternalTechJobView
        job={{
          id: job.id,
          jobNumber: job.jobNumber,
          status: job.status,
          updatedAt: job.updatedAt.toISOString(),
          clientApproved: job.clientApproved,
          approvalDate: job.approvalDate ? job.approvalDate.toISOString() : null,
          deviceType: job.deviceType,
          brand: job.brand,
          model: job.model,
          serialOrImei: job.serialOrImei,
          accessories: job.accessories,
          externalDiagnosis: job.externalDiagnosis,
          partsNeeded: job.partsNeeded,
          externalTechBill: getExternalTechBill(job),
          repairTimeline: job.repairTimeline,
          timelineMinMinutes: job.timelineMinMinutes ?? null,
          timelineMaxMinutes: job.timelineMaxMinutes ?? null,
          timelineConfidence: job.timelineConfidence ?? null,
          timelineNote: job.timelineNote ?? null,
        }}
        returnTo={safeReturnTo}
      />
    );
  }

  const canSeeMessages = ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);

  const includeBase = {
    client: { select: { id: true, fullName: true, organization: true, phone: true, email: true } },
    assignedTo: true,
    photos: { select: { id: true, label: true, visibility: true }, orderBy: { uploadedAt: "asc" as const } },
    auditLogs: {
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "desc" as const },
    },
  } as const;

  const job = await prisma.job.findFirst({ where, include: { ...includeBase, oneTimeExternalAssignment: true } });

  if (!job) {
    notFound();
  }

  const clientPayments = can.viewFinancials(user)
    ? await prisma.invoice.findUnique({
        where: { jobId: job.id },
        select: {
          payments: {
            select: {
              id: true,
              amount: true,
              kind: true,
              method: true,
              reference: true,
              note: true,
              receivedAt: true,
              createdBy: { select: { name: true } },
            },
            orderBy: { receivedAt: "desc" },
          },
        },
      }).then((invoice) =>
        // Each line carries its printable document, so a receipt can be
        // printed from the job rather than hunted for under Documents.
        (invoice?.payments ?? []).map((p) => ({ ...p, docHref: p.kind === "REFUND" ? null : `/api/payments/${p.id}/receipt` })),
      ).catch(readFailed("(app)/jobs/[id]/page.tsx", []))
    : [];

  // Refunds are Refund rows, not Payment rows with kind REFUND, so the billing
  // tab — which rebuilt the running balance from payments alone — showed a
  // refunded job as still fully paid and overstated what the customer had
  // parted with. They are folded in here in the payment shape the tab already
  // knows how to render and subtract.
  const clientRefunds = can.viewFinancials(user)
    ? await prisma.refund
        .findMany({
          where: { orgId, invoice: { jobId: job.id } },
          select: {
            id: true,
            amount: true,
            method: true,
            reference: true,
            note: true,
            refundedAt: true,
            createdBy: { select: { name: true } },
          },
          orderBy: { refundedAt: "desc" },
        })
        .then((rows) =>
          rows.map((r) => ({
            id: r.id,
            amount: r.amount,
            kind: "REFUND",
            method: r.method,
            reference: r.reference,
            note: r.note,
            receivedAt: r.refundedAt,
            createdBy: r.createdBy,
            docHref: `/api/refunds/${r.id}`,
          })),
        )
        .catch(readFailed("(app)/jobs/[id]/page.tsx", []))
    : [];

  // Credit notes against the job's invoice. They reduce what the client owes
  // without being money in, so the billing tab subtracts them separately.
  const clientCredited = can.viewFinancials(user)
    ? await prisma.creditNote
        .findMany({ where: { orgId, invoice: { jobId: job.id } }, select: CREDIT_NOTE_AMOUNT_SELECT })
        .then((rows) => sumCreditedBase(rows, org.baseCurrency))
        .catch(readFailed("(app)/jobs/[id]/page.tsx", 0))
    : 0;

  const clientLedger = [...clientPayments, ...clientRefunds].sort(
    (a, b) => b.receivedAt.getTime() - a.receivedAt.getTime(),
  );
  const technicianPayouts = can.reviewExternalBills(user) || user.role === "ADMIN"
    ? await prisma.technicianPayout.findMany({
        where: { orgId, jobId: job.id },
        select: {
          id: true,
          amount: true,
          method: true,
          reference: true,
          note: true,
          paidAt: true,
          recordedBy: { select: { name: true } },
        },
        orderBy: { paidAt: "desc" },
      }).catch(readFailed("(app)/jobs/[id]/page.tsx", []))
    : [];

  const technicians =
    can.assignJobs(user)
      ? await prisma.user.findMany({
          where: {
            orgId,
            ...CAN_BE_GIVEN_WORK,
            role: { in: [Role.TECHNICIAN_INTERNAL, Role.TECHNICIAN_EXTERNAL] },
          },
          select: { id: true, name: true, role: true },
          orderBy: [{ role: "asc" }, { name: "asc" }],
        })
      : [];

  const jobWithBilling = {
    ...job,
    photos: maySeePhotos(user, job) ? job.photos : undefined,
    // What the repair cost the business goes to the browser only for those who may see it.
    externalTechBill: can.viewCosts(user) ? getExternalTechBill(job) : null,
    ...(can.viewCosts(user) ? {} : {
      externalTechFee: null,
      oneTimeExternalAssignment: job.oneTimeExternalAssignment
        ? { ...job.oneTimeExternalAssignment, agreedRepairCost: null, expectedPartsCost: null }
        : job.oneTimeExternalAssignment,
    }),
    clientBill: getClientBill(job),
    // The name kept on the entry when the account has since been removed.
    auditLogs: (can.viewCosts(user) ? job.auditLogs : historyWithoutCosts(job.auditLogs)).map((log) => ({ ...log, user: { name: log.user?.name ?? log.userName ?? "Removed account" } })),
  };

  // Device history: show other jobs for the same device when available.
  // We avoid exposing any client info here; this is only rendered for non-external roles.
  let deviceHistory: Array<{
    id: string;
    jobNumber: string;
    status: typeof job.status;
    receivedAt: Date;
    completedAt: Date | null;
    updatedAt: Date;
  }> = [];

  try {
    const deviceId = (job as typeof job & { deviceId?: string | null }).deviceId ?? null;
    const serialOrImei = (job as typeof job & { serialOrImei?: string | null }).serialOrImei ?? null;

    if (deviceId) {
      deviceHistory = await prisma.job.findMany({
        where: { orgId, ...branchWhere(user), deviceId, id: { not: job.id } },
        orderBy: { receivedAt: "desc" },
        take: 10,
        select: { id: true, jobNumber: true, status: true, receivedAt: true, completedAt: true, updatedAt: true },
      });
    } else if (serialOrImei) {
      // A trade that names its item by plate or serial (a garage's vehicle)
      // follows the item, whoever owns it now; repair keeps to the client.
      const followItem = Boolean(orgTrade.template.identifierField);
      deviceHistory = await prisma.job.findMany({
        where: { orgId, ...branchWhere(user), ...(followItem ? {} : { clientId: job.clientId }), serialOrImei, id: { not: job.id } },
        orderBy: { receivedAt: "desc" },
        take: 10,
        select: { id: true, jobNumber: true, status: true, receivedAt: true, completedAt: true, updatedAt: true },
      });
    }
  } catch {
    deviceHistory = [];
  }

  type OutboundRow = {
    id: string; to: string; body: string; type: string;
    status: string;
    sentAt: Date | null; createdAt: Date; providerDeliveryStatus: string | null;
    lastError: string | null;
  };
  type InboundRow = {
    id: string; from: string; body: string | null; mediaType: string | null;
    mediaCaption: string | null; timestamp: Date; isRead: boolean;
  };

  let outboundMessages: OutboundRow[] = [];
  let inboundMessages: InboundRow[] = [];

  if (canSeeMessages) {
    const msgSelect = {
      id: true, to: true, body: true, type: true,
      status: true,
      sentAt: true, createdAt: true, providerDeliveryStatus: true,
      lastError: true,
    } as const;

    // Messages linked directly to the job
    const [jobOutbound, linkedRequest] = await Promise.all([
      prisma.outboundMessage.findMany({
        where: { orgId, jobId: job.id },
        orderBy: { createdAt: "asc" },
        select: msgSelect,
      }),
      prisma.repairRequest.findFirst({
        where: { orgId, linkedJobId: job.id },
        select: { id: true },
      }).catch(readFailed("(app)/jobs/[id]/page.tsx", null)),
    ]);

    // Messages sent during the repair request phase (before job creation)
    const requestOutbound = linkedRequest
      ? await prisma.outboundMessage.findMany({
          where: { orgId, repairRequestId: linkedRequest.id },
          orderBy: { createdAt: "asc" },
          select: msgSelect,
        })
      : [];

    // Deduplicate by id and sort chronologically
    const seen = new Set<string>();
    outboundMessages = [...jobOutbound, ...requestOutbound]
      .filter((m) => { if (seen.has(m.id)) return false; seen.add(m.id); return true; })
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    inboundMessages = await prisma.inboundMessage.findMany({
      where: { orgId, jobId: job.id },
      orderBy: { timestamp: "asc" },
      select: {
        id: true, from: true, body: true, mediaType: true,
        mediaCaption: true, timestamp: true, isRead: true,
      },
    }).catch(readFailed("(app)/jobs/[id]/page.tsx", []));
  }

  const documentTimeline = canViewJobDocumentTimeline(user)
    ? await loadJobDocumentTimeline({
        orgId,
        jobId: job.id,
        jobNumber: job.jobNumber,
        receivedAt: job.receivedAt,
      }).catch(readFailed("(app)/jobs/[id]/page.tsx", []))
    : [];

  const portalMessages = await prisma.repairMessage.findMany({
    where: { orgId, jobId: id },
    orderBy: { createdAt: "asc" },
    select: { id: true, authorType: true, authorName: true, body: true, createdAt: true },
  }).catch(readFailed("(app)/jobs/[id]/page.tsx", []));

  const [assessments, warrantyInfo] = await Promise.all([
    prisma.diagnosisReport.findMany({
      where: { orgId, jobId: id },
      orderBy: { createdAt: "desc" },
      select: { id: true, visibility: true, summary: true, findings: true, recommendedWork: true, riskNotes: true },
    }).catch(readFailed("(app)/jobs/[id]/page.tsx", [])),
    prisma.job.findFirst({ where: { id, orgId }, select: { assignedToId: true, warrantyMonths: true, warrantyExpiresAt: true, diagnosisNotes: true, externalDiagnosis: true, recommendedRepair: true, workDone: true } }),
  ]);
  // The assessment report needs diagnosis + repair details first (parts optional).
  // Each may live in more than one field depending on the workflow.
  const canAssess =
    Boolean(((warrantyInfo?.diagnosisNotes ?? "") + (warrantyInfo?.externalDiagnosis ?? "")).trim())
    && Boolean(((warrantyInfo?.recommendedRepair ?? "") + (warrantyInfo?.workDone ?? "")).trim());
  // Permission to manage the assessment / warranty (mirrors assessment-actions).
  const assessmentUser = { id: user.id, role: user.role, permissions: user.permissions ?? [] };
  const assessmentJob = { assignedToId: warrantyInfo?.assignedToId ?? null };
  const mayAssess = canManageJobAssessment(assessmentUser, assessmentJob, "assess");
  const maySetWarranty = canManageJobAssessment(assessmentUser, assessmentJob, "approve");
  // Portal replies: same roles as the WhatsApp manual reply.
  const canReplyPortal = ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);
  const fieldLabel = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const ta = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

  // ADMIN/OPS can move this job to a different client account (e.g. sort a
  // job for a hospital's clinic that was booked under the hospital).
  const canMoveJob = ["ADMIN", "OPS"].includes(user.role);
  const moveCandidates = canMoveJob
    ? await prisma.client.findMany({
        where: { orgId, id: { not: job.clientId } },
        select: { id: true, fullName: true, phone: true, organization: true },
        orderBy: [{ organization: "asc" }, { fullName: "asc" }],
        take: 500,
      }).catch(readFailed("(app)/jobs/[id]/page.tsx", []))
    : [];

  // Parts drawn from real stock. Reserved parts are still on the shelf but
  // spoken for; fitting one takes it out of inventory for good. External techs
  // are excluded here as they are everywhere else stock and pricing are shown.
  // External techs never reach this branch — the page returns ExternalTechJobView
  // above — so the role test here is only about who may move stock.
  // parts-actions.ts re-checks server-side; this just decides read-only vs not.
  const canRecordParts =
    can.manageInventory({ role: user.role, permissions: user.permissions })
    || user.role === "TECHNICIAN_INTERNAL";

  const [warrantyClaims, sameClientJobs] = await Promise.all([
    prisma.warrantyClaim.findMany({
      where: { orgId, ...branchWhere(user), originalJobId: id },
      orderBy: { openedAt: "desc" },
      select: {
        id: true, status: true, reason: true, resolution: true,
        openedAt: true, closedAt: true,
        warrantyJob: { select: { id: true, jobNumber: true } },
      },
    }).catch(readFailed("(app)/jobs/[id]/page.tsx", [])),
    // Candidates for "the repair we did under warranty": this client's other
    // jobs, newest first. Anything else would be someone else's device.
    prisma.job.findMany({
      where: { orgId, ...branchWhere(user), clientId: job.clientId, id: { not: id } },
      orderBy: { receivedAt: "desc" },
      take: 20,
      select: { id: true, jobNumber: true },
    }).catch(readFailed("(app)/jobs/[id]/page.tsx", [])),
  ]);

  const [stockLocation, availableParts, jobPartLines] = await Promise.all([
    prisma.stockLocation.findFirst({
      where: { orgId, isActive: true },
      // The default location (ADR-008); the oldest until one is flagged.
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.part.findMany({
      where: { orgId, isActive: true },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, sku: true, name: true, qtyOnHand: true, qtyReserved: true },
    }),
    prisma.partReservation.findMany({
      where: { jobId: job.id, job: { orgId }, status: { in: ["RESERVED", "CONSUMED"] } },
      orderBy: { reservedAt: "asc" },
      select: {
        id: true, partId: true, quantity: true, status: true,
        reservedAt: true, consumedAt: true,
        part: { select: { name: true, sku: true, trackSerials: true } },
      },
    }),
  ]);

  const partsPanel = (
    <JobPartsPanel
      staged={Boolean(orgTrade.stages)}
      jobId={job.id}
      locationId={stockLocation?.id ?? null}
      locationName={stockLocation?.name ?? null}
      parts={toClientSafe(availableParts)}
      lines={jobPartLines.map((line) => ({
        id: line.id,
        partId: line.partId,
        name: line.part?.name ?? "Part",
        sku: line.part?.sku ?? "",
        quantity: line.quantity,
        status: line.status,
        reservedAt: line.reservedAt,
        consumedAt: line.consumedAt,
        trackSerials: line.part?.trackSerials ?? false,
      }))}
      readOnly={!canRecordParts}
    />
  );

  const movePanel = canMoveJob && moveCandidates.length > 0 ? (
    <div className="flex justify-end">
      <MoveJobPanel jobId={job.id} currentClientName={clientDisplayName(job.client, "this account")} candidates={moveCandidates} />
    </div>
  ) : null;

  // Client portal thread — visible to staff; two-way with the customer's portal.
  const portalPanel = portalMessages.length > 0 ? (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
      <p className="mb-2 text-[0.75rem] font-bold text-[var(--ink-muted)]">Client portal messages</p>
      <ul className="mb-3 space-y-2">
        {portalMessages.map((m) => {
          const staff = m.authorType === "STAFF";
          return (
            <li key={m.id} className={`flex flex-col ${staff ? "items-end" : "items-start"}`}>
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[0.8125rem] ${staff ? "bg-[var(--accent)]/15 text-[var(--ink)]" : "bg-[var(--panel-strong)] text-[var(--ink)]"}`}>{m.body}</div>
              <span className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{staff ? m.authorName : `${m.authorName} (client)`}, {formatEATDateTime(m.createdAt)}</span>
            </li>
          );
        })}
      </ul>
      {canReplyPortal ? (
        <form action={staffReplyRepairMessageAction} className="flex gap-2">
          <input type="hidden" name="jobId" value={id} />
          <input name="body" required pattern=".*\S.*" title="Type a message before sending." maxLength={4000} aria-label="Reply to the client" placeholder="Reply to the client" className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50" />
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem]">Reply</SubmitButton>
        </form>
      ) : null}
    </div>
  ) : null;

  // Assessment report (AI-drafted, staff-reviewed) + warranty — surfaced to the client portal.
  // The download sits with the job's other documents. Same rule as the PDF
  // route: an internal technician only on their own job. (External technicians
  // never reach this part of the page.)
  const assessmentReportReady =
    assessments.length > 0 && canAssess
    && (user.role !== "TECHNICIAN_INTERNAL" || warrantyInfo?.assignedToId === user.id);
  // Warranty: under the assessment report for repair, on its own for a trade
  // that gives one (its jobs have no assessment report).
  const warrantyBlock = (
      <>
        {/* A trade that gives no warranty (lib/trades) has no warranty here. */}
        {orgTrade.template.warranty ? (
        <div className="border-t border-[var(--line)] pt-3">
          <p className="mb-1.5 text-[0.75rem] font-bold text-[var(--ink-muted)]">Warranty</p>
          <p className="mb-2 text-[0.8125rem] text-[var(--ink-muted)]">
            {warrantyInfo?.warrantyExpiresAt
              ? `Covered for ${warrantyInfo.warrantyMonths} month${warrantyInfo.warrantyMonths === 1 ? "" : "s"}, until ${formatEATDate(warrantyInfo.warrantyExpiresAt)}.`
              : "No warranty set."}
          </p>
          {maySetWarranty ? (
            <form action={setWarrantyAction} className="flex items-center gap-2">
              <input type="hidden" name="jobId" value={id} />
              <input name="months" aria-label="Warranty in months" type="number" min={0} max={60} defaultValue={warrantyInfo?.warrantyMonths ?? 0} className="w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem]" />
              <span className="text-[0.8125rem] text-[var(--ink-muted)]">months</span>
              <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem]">Set warranty</SubmitButton>
            </form>
          ) : null}

          <div className="mt-4 border-t border-[var(--line)] pt-3">
            <WarrantyClaimsPanel
              jobId={id}
              coverageMonths={warrantyInfo?.warrantyMonths ?? null}
              coverageExpiresAt={warrantyInfo?.warrantyExpiresAt ? warrantyInfo.warrantyExpiresAt.toISOString() : null}
              claims={warrantyClaims.map((c) => ({
                id: c.id,
                status: c.status,
                reason: c.reason,
                resolution: c.resolution,
                openedAt: c.openedAt.toISOString(),
                closedAt: c.closedAt ? c.closedAt.toISOString() : null,
                warrantyJob: c.warrantyJob,
              }))}
              linkableJobs={sameClientJobs}
              canRaise={can.createJob(user) || can.approveWork(user)}
              canSettle={can.approveWork(user)}
            />
          </div>
        </div>
        ) : null}
      </>
  );

  const assessmentPanel = (
    <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Assessment report</p>
          <div className="flex items-center gap-2">
              {assessments.length > 0 && canAssess ? (
                <ShareButton url={`/api/jobs/${id}/assessment-pdf`} />
              ) : null}
            {assessments.some((r) => r.visibility !== "INTERNAL") && canAssess && mayAssess && (job.client?.phone || job.client?.email) ? (
              <SendAssessmentButton jobId={id} hasPhone={Boolean(job.client?.phone)} hasEmail={Boolean(job.client?.email)} />
            ) : null}
            {!mayAssess ? null : canAssess ? (
              <form action={generateAssessmentAction}>
                <input type="hidden" name="jobId" value={id} />
                <SubmitButton bare className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--accent)]"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden><path d="M12 3l1.6 4.9L18.5 9.5l-4.9 1.6L12 16l-1.6-4.9L5.5 9.5l4.9-1.6L12 3Z"/></svg>Generate AI draft</SubmitButton>
              </form>
            ) : (
              <button type="button" disabled title="Add the diagnosis and repair details first" className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink-muted)] opacity-60"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden><path d="M12 3l1.6 4.9L18.5 9.5l-4.9 1.6L12 16l-1.6-4.9L5.5 9.5l4.9-1.6L12 3Z"/></svg>Generate AI draft</button>
            )}
          </div>
        </div>
        {!canAssess ? (
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">Complete the <span className="font-semibold">diagnosis</span> and <span className="font-semibold">repair details</span> first (parts optional). The report can then be generated and downloaded.</p>
        ) : assessments.length === 0 ? (
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">No assessment yet. Draft one, edit it, then publish it to the client.</p>
        ) : (
          assessments.map((r) => {
            const visible = r.visibility !== "INTERNAL";
            return (
              <div key={r.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]/40 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${visible ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-[var(--panel-strong)] text-[var(--ink-muted)]"}`}>{visible ? "Visible to client" : "Internal draft"}</span>
                  {mayAssess ? <div className="flex gap-2">
                    <form action={publishAssessmentAction}>
                      <input type="hidden" name="reportId" value={r.id} />
                      <input type="hidden" name="jobId" value={id} />
                      <input type="hidden" name="visible" value={String(!visible)} />
                      <SubmitButton bare className="rounded-lg border border-[var(--line)] px-2.5 py-1 text-[0.75rem] font-semibold hover:bg-[var(--panel-strong)]">{visible ? "Unpublish" : "Publish to client"}</SubmitButton>
                    </form>
                    <form action={deleteAssessmentAction}>
                      <input type="hidden" name="reportId" value={r.id} />
                      <input type="hidden" name="jobId" value={id} />
                      <SubmitButton bare className="rounded-lg border border-red-400/40 px-2.5 py-1 text-[0.75rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400">Delete</SubmitButton>
                    </form>
                  </div> : null}
                </div>
                <form action={updateAssessmentAction} className="space-y-2">
                  <input type="hidden" name="reportId" value={r.id} />
                  <input type="hidden" name="jobId" value={id} />
                  <label className={fieldLabel}>
                    Summary
                    <input name="summary" defaultValue={r.summary} className={ta} />
                  </label>
                  <label className={fieldLabel}>
                    What we found
                    <textarea name="findings" defaultValue={r.findings ?? ""} rows={2} className={ta} />
                  </label>
                  <label className={fieldLabel}>
                    Work recommended or done
                    <textarea name="recommendedWork" defaultValue={r.recommendedWork ?? ""} rows={2} className={ta} />
                  </label>
                  <label className={fieldLabel}>
                    Notes and advice
                    <textarea name="riskNotes" defaultValue={r.riskNotes ?? ""} rows={2} className={ta} />
                  </label>
                  {mayAssess ? <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.75rem]">Save report</SubmitButton> : null}
                </form>
              </div>
            );
          })
        )}

        {warrantyBlock}
      </div>
  );

  // Collection & delivery: field visits linked to this job. External
  // technicians never reach this view (they get their own above), which
  // matters because visits carry the client's name and address.
  const [jobVisits, fieldEnabled] = await Promise.all([
        prisma.fieldVisit.findMany({
          where: { orgId, jobId: job.id },
          orderBy: { scheduledAt: "desc" },
          take: 10,
          select: { id: true, type: true, status: true, scheduledAt: true, completedAt: true, signoffName: true, assignedTo: { select: { name: true } } },
        }).catch(readFailed("(app)/jobs/[id]/page.tsx", [])),
        getOrgModules(orgId).then((m) => m.has("FIELD")).catch(() => false),
      ]);
  const visitsPanel = (
    <JobVisitsPanel
      jobId={job.id}
      jobStatus={job.status}
      canSchedule={fieldEnabled && can.manageFieldVisits(user)}
      onsiteLabel={orgTrade.stages ? "On-site work" : undefined}
      staged={Boolean(orgTrade.stages)}
      visits={jobVisits.map((v) => ({ id: v.id, type: v.type, status: v.status, scheduledAt: v.scheduledAt, completedAt: v.completedAt, signoffName: v.signoffName, assignedTo: v.assignedTo?.name ?? null }))}
    />
  );

  // What the client said about this job. Staff who deal with clients only:
  // a technician's view of a job carries no client feedback.
  const clientVoice = canSeeMessages
    ? await Promise.all([
        prisma.jobFeedback.findFirst({ where: { orgId, jobId: job.id }, select: { rating: true, comment: true, createdAt: true } }),
        prisma.complaint.findMany({
          where: { orgId, jobId: job.id },
          orderBy: { createdAt: "desc" },
          select: { id: true, complaintNumber: true, status: true, satisfactionRating: true },
        }),
      ]).then(([rating, complaints]) => (rating || complaints.length ? { rating, complaints } : null))
    : null;

  // The trade's own tools on this job (lib/trades/workspace); none for repair.
  const workspace = orgTrade.stages ? tradeWorkspace(orgTrade.template.key) : null;
  const hereStage = workspace && orgTrade.stages ? currentStage(orgTrade.stages, job) : undefined;
  const jobOpen = !["COMPLETED", "DELIVERED", "CLOSED"].includes(job.status);
  const checklistItems = workspace && hereStage && jobOpen ? stageChecklist(hereStage, workspace) : [];
  const ticked = hereStage ? readChecks(job.stageChecks)[hereStage.key] ?? [] : [];
  const approvalStep = workspace && orgTrade.stages ? approvalStepFor(orgTrade.stages, approvingStageKeys(orgTrade.stages, workspace), job) : null;
  const statusOrigin = linkOriginForOrg(orgId);
  // A deposit is due while the job is open and nothing has been paid on it.
  const depositDue = Boolean(workspace?.deposit) && jobOpen && can.viewFinancials(user) && !clientPayments.some((p) => p.kind !== "REFUND");
  const idField = orgTrade.template.identifierField ? orgTrade.template.intakeFields?.find((f) => f.key === orgTrade.template.identifierField) : undefined;
  // A site visit planned from the job (Field module): linked to it, with the
  // address the job was booked with.
  const visitAnswers = (job.intakeDetails ?? {}) as Record<string, unknown>;
  const visitAddress = workspace?.siteVisit?.addressField ? String(visitAnswers[workspace.siteVisit.addressField] ?? "") : "";
  // Not once the job is finished: there is nothing left to visit or deliver.
  const siteVisit = workspace?.siteVisit && jobOpen && fieldEnabled && can.manageFieldVisits(user)
    ? {
        label: workspace.siteVisit.label,
        href: `/field/new?${new URLSearchParams({ jobId: job.id, type: workspace.siteVisit.type, ...(visitAddress ? { address: visitAddress } : {}) }).toString()}`,
        planned: jobVisits.filter((v) => v.status !== "COMPLETED" && v.status !== "CANCELLED").length,
      }
    : null;
  // A booked appointment (a fitting), shown and edited in the business's zone.
  const orgZone = workspace?.appointment ? await loadOrgZone(orgId) : null;
  const appointment = workspace?.appointment && orgZone
    ? {
        label: workspace.appointment.label,
        shown: job.appointmentAt
          ? `${job.appointmentAt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: orgZone })} at ${job.appointmentAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: orgZone })}`
          : null,
        value: job.appointmentAt ? localInputValue(job.appointmentAt, orgZone) : "",
      }
    : null;
  // Costs paid for the client and passed on at cost (a clearing agent's duty).
  const passRows = workspace?.passThrough ? readPassThrough(job.passThroughCosts) : [];
  const passThrough = workspace?.passThrough && can.viewFinancials(user)
    ? {
        rows: passRows,
        canEdit: can.approveInvoices(user) && jobOpen,
        billShown: typeof job.clientBill === "number" ? formatMoney(job.clientBill, org.baseCurrency) : null,
        costsShown: formatMoney(passThroughTotal(passRows), org.baseCurrency),
      }
    : null;
  // An insurance job (garage): the insurer's recorded answer and the claim pack.
  const insurerRecord = workspace?.insurerApproval ? readInsurerApproval(job.intakeDetails) : null;
  const insurerOnJob = String(visitAnswers.insurer ?? "").trim();
  const insurer = workspace?.insurerApproval && (insurerOnJob || insurerRecord || (approvalStep && jobOpen))
    ? {
        waiting: Boolean(approvalStep && jobOpen),
        canRecord: can.approveQuotations(user) || can.approveInvoices(user),
        insurer: insurerOnJob,
        reference: String(visitAnswers.claimNumber ?? "").trim(),
        recorded: insurerRecord
          ? {
              line: `Approved by ${insurerRecord.insurer}, reference ${insurerRecord.reference}${insurerRecord.amount !== null && can.viewFinancials(user) ? `, for ${formatMoney(insurerRecord.amount, org.baseCurrency)}` : ""}, on ${formatEATDate(new Date(insurerRecord.at))}${insurerRecord.by ? `. Recorded by ${insurerRecord.by}` : ""}.`,
            }
          : null,
        packHref: `/jobs/${job.id}/claim-pack`,
      }
    : null;
  const tradePanel = workspace ? (
    <TradeJobPanel
      jobId={job.id}
      stageLabel={hereStage?.label ?? null}
      checklist={hereStage && checklistItems.length > 0 ? { stageKey: hereStage.key, items: checklistItems.map((label) => ({ label, done: ticked.includes(label) })) } : null}
      canTick={can.createJob(user) || can.editDiagnosis(user)}
      deposit={workspace.deposit ? { due: depositDue, href: `/jobs/${job.id}?tab=financials` } : null}
      approval={approvalStep && jobOpen ? { stageLabel: approvalStep.current.label, nextLabel: approvalStep.next.label, link: statusOrigin ? `${statusOrigin}${statusPathFor(job.jobNumber)}` : statusPathFor(job.jobNumber) } : null}
      history={idField && deviceHistory.length > 0 ? {
        label: `Earlier jobs for this ${idField.label.toLowerCase()}`,
        jobs: deviceHistory.slice(0, 5).map((h) => ({ href: `/jobs/${h.id}`, jobNumber: h.jobNumber, when: formatEATDate(h.receivedAt) })),
      } : null}
      siteVisit={siteVisit}
      appointment={appointment}
      passThrough={passThrough}
      insurer={insurer}
      repeatHref={workspace.repeatOrder && can.createJob(user) ? `/jobs/new?clientId=${encodeURIComponent(job.clientId)}&repeat=${encodeURIComponent(job.id)}` : null}
    />
  ) : null;

  return (
    <>
      <RecordAddress kind="job" id={id} orgId={orgId} />
    <FormErrorBanner message={jobError} />
    {clientVoice ? <JobClientVoice rating={clientVoice.rating} complaints={clientVoice.complaints} /> : null}
    <JobDetailTabs
      vatChoice={!orgTrade.stages || Boolean(job.vatApplicable) || await jobVatDefault(prisma, orgId)}
      role={user.role}
      permissions={user.permissions}
      tradeStages={orgTrade.stages}
      defaultPaymentKind={depositDue ? "DEPOSIT" : "PAYMENT"}
      tradeWords={orgTrade.template.key === "repair" ? null : orgTrade.template.words}
      tradeHasItem={orgTrade.template.hasItem}
      intakeRows={intakeAnswerRows(orgTrade.template.intakeFields, job.intakeDetails)}
      orgBaseCurrency={org.baseCurrency}
      supportedCurrencies={org.supportedCurrencies}
      job={JSON.parse(JSON.stringify({ ...jobWithBilling, outboundMessages, inboundMessages, clientPayments: clientLedger, clientCredited, technicianPayouts }))}
      technicians={technicians}
      deviceHistory={deviceHistory}
      returnTo={safeReturnTo}
      returnLabel={returnLabel}
      initialTab={tab}
      documentTimeline={documentTimeline}
      // The assessment report is a repair document; another trade quotes instead.
      assessmentSlot={orgTrade.stages
        ? orgTrade.template.warranty
          ? <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">{warrantyBlock}</div>
          : undefined
        : assessmentPanel}
      assessmentReportReady={assessmentReportReady}
      partsSlot={partsPanel}
      moveSlot={movePanel}
      tradeSlot={tradePanel}
      portalSlot={portalPanel}
      visitsSlot={visitsPanel}
      canAddPhotos={photosAllowed(user, job, job.auditLogs.find((log) => log.action === "JOB_CREATED")?.createdAt ?? null)}
    />
    </>
  );
}

/** A moment as the value of a datetime-local input, in the business's zone. */
function localInputValue(at: Date, zone: string): string {
  const p = zonedParts(at, zone);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}
