"use server";

import { loadScreenWords } from "@/lib/trades/screen-words";
import {
  CommunicationStatus,
  JobStatus,
  RecommendationOption,
  RepairPath,
  Role,
  PaymentMethod,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { creditCancelledTradeJob } from "@/lib/trades/cancel-credit";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { findRecentDuplicate } from "@/lib/dedup";
import { resolveTechCost } from "@/lib/billing";
import { jobBillBelowCost } from "@/lib/commercial/margin-guard";
import { can } from "@/lib/permissions";
import { sanitizeOptionalText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import {
  notifyEstimateSubmitted,
  notifyJobAssigned,
  notifyTimelineUpdate,
  notifyDelayNote,
  notifyPaymentReceived,
  notifyPayoutGenerated,
  notifyStageChange,
} from "@/lib/notifications";
import { approvedWording } from "@/lib/notifications/templates";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import type { WhatsAppDocumentKind } from "@/lib/notifications/whatsapp-document-outbox";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { issueJobQuotation } from "@/lib/commercial/job-quotation";
import { issueRefund } from "@/lib/commercial/refunds";
import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { generateAssessmentBuffer } from "@/lib/pdf/generate-assessment";
import { generateInvoiceBuffer } from "@/lib/pdf/generate-invoice";
import { BILL_LOCKED_MESSAGE, issueJobInvoice, issueJobInvoiceForDocument, jobBillLock } from "@/lib/commercial/job-invoice";
import { generateJobCardBuffer } from "@/lib/pdf/generate-job-card";
import { createDeliveryNoteFromInvoice } from "@/lib/commercial/delivery-note-from-invoice";
import { recordTechnicianPayout, TECH_COST_LOCKED_MESSAGE, techCostLocked } from "@/lib/commercial/technician-payouts";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { formatMoney, isSupportedCurrency, normalizeCurrency } from "@/lib/currency";

import { checkJobMove, needsPriceFirst, NEEDS_PRICE_MESSAGE, techBillOpen } from "@/lib/jobs/lifecycle";
import { afterJobTransition, jobTransitionFields, transitionJob } from "@/lib/jobs/transition";
import { jobHistoryWrite } from "@/lib/audit/record";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { checkStageMove, currentStage, mayCancel, nextStages } from "@/lib/trades/stage-moves";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";
import { shownDeviceName } from "@/lib/jobs/device-name";
const workflowReasonValues = [
  "NONE",
  "PARTS_PENDING",
  "SPECIALIST_ESCALATION",
  "CLIENT_DECLINED",
  "UNREPAIRABLE",
  "CUSTOMER_CANCELLED",
  "OTHER",
  "CLIENT_APPROVED",
  "CLIENT_APPROVED_PARTS_PENDING",
  "CLIENT_APPROVED_AWAITING_DEVICE",
] as const;

const updateSchema = z.object({
  jobId: z.string().min(1),
  expectedUpdatedAt: z.string().optional(),
  assignedToId: z.string().optional(),
  diagnosisNotes: z.string().optional(),
  externalDiagnosis: z.string().optional(),
  partsNeeded: z.string().optional(),
  externalTechBill: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().optional(),
  ),
  clientBill: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().optional(),
  ),
  externalTechFee: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().optional(),
  ),
  vatApplicable: z.enum(["true", "false"]).optional(),
  externalPaymentRef: z.string().optional(),
  // Selects in the workflow form submit "" for "Not set". A raw nativeEnum
  // rejected that empty string, so the WHOLE workflow save failed ("Invalid
  // option") whenever recommendation/communication were left unset — another
  // variant of the must-save-three-times behaviour.
  recommendationOption: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.nativeEnum(RecommendationOption).optional(),
  ),
  communicationStatus: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.nativeEnum(CommunicationStatus).optional(),
  ),
  clientConversationNote: z.string().optional(),
  // An unselected repair-path select and untouched timeline builder inputs
  // submit "". NativeEnum/positive-number schemas rejected those empty
  // strings, so the WHOLE save failed ("Invalid option" / "Too small") and
  // the diagnosis notes typed alongside were discarded — the second-save
  // behaviour. Same preprocess as the recommendation/communication selects.
  repairPath: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.nativeEnum(RepairPath).optional(),
  ),
  repairTimeline: z.string().optional(),
  timelineMinValue: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().nonnegative().optional(),
  ),
  timelineMaxValue: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().nonnegative().optional(),
  ),
  timelineUnit: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["HOUR", "DAY", "WEEK"]).optional(),
  ),
  timelineConfidence: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["FIRM", "ESTIMATED", "PARTS_DEPENDENT"]).optional(),
  ),
  timelineNote: z.string().optional(),
  workflowReason: z.enum(workflowReasonValues).optional(),
  statusNote: z.string().optional(),
  workDone: z.string().optional(),
  partsReplaced: z.string().optional(),
  nextStatus: z.nativeEnum(JobStatus).optional(),
  // A trade stage to move to (lib/trades). Its status follows from the stage.
  nextStage: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  ),
  deliveryMethod: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["PICKUP", "DELIVERY", "COURIER"]).optional(),
  ),
  deliveredTo: z.string().optional(),
});

// Strip commas and currency prefixes so "50,000" or "UGX 50,000" parses correctly
function parseAmount(value: unknown): number {
  const raw = typeof value === "string"
    ? value.replace(/[^\d.]/g, "").trim()  // remove anything that's not a digit or dot
    : String(value ?? "");
  return raw ? Number(raw) : NaN;
}

const recordClientPaymentSchema = z.object({
  jobId: z.string().min(1),
  amount: z.preprocess(parseAmount, z.number().positive("Enter a valid payment amount")),
  kind: z.enum(["PAYMENT", "DEPOSIT", "PARTIAL", "BALANCE", "REFUND", "ADJUSTMENT"]).default("PAYMENT"),
  method: z.string().optional(),
  reference: z.string().optional(),
  note: z.string().optional(),
  confirmOverpayment: z.enum(["true", "false"]).optional(),
  currency: z.string().optional(),
  exchangeRateToBase: z.preprocess(
    (value) => {
      const raw = typeof value === "string" ? value.trim() : "";
      if (!raw) return undefined;
      return Number(raw);
    },
    z.number().positive().optional(),
  ),
});

const recordTechnicianPayoutSchema = z.object({
  jobId: z.string().min(1),
  amount: z.preprocess(parseAmount, z.number().positive("Enter a valid payout amount")),
  method: z.string().optional(),
  reference: z.string().optional(),
  note: z.string().optional(),
  confirmOverpayment: z.enum(["true", "false"]).optional(),
});

const oneTimeExternalSchema = z.object({
  jobId: z.string().min(1),
  expectedUpdatedAt: z.string().optional(),
  technicianName: z.string().min(1),
  phone: z.string().min(3),
  specialization: z.string().optional(),
  agreedRepairCost: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().optional(),
  ),
  expectedPartsCost: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().optional(),
  ),
  partsNotes: z.string().optional(),
  assignedDate: z.string().min(1),
  expectedReturnDate: z.string().optional(),
  returnedDate: z.string().optional(),
  instructions: z.string().optional(),
  progressNotes: z.string().optional(),
  finalOutcome: z.string().optional(),
  outsourcingStatus: z.nativeEnum(JobStatus).optional(),
});

function toMiddayUtcDate(value: string | undefined) {
  if (!value) return null;
  // Expect YYYY-MM-DD (from <input type="date">). Use midday UTC to avoid timezone rollbacks.
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function buildTimeline(payload: z.infer<typeof updateSchema>) {
  const unitMinutes =
    payload.timelineUnit === "HOUR"
      ? 60
      : payload.timelineUnit === "DAY"
        ? 60 * 24
        : payload.timelineUnit === "WEEK"
          ? 60 * 24 * 7
          : null;

  if (!unitMinutes || (!payload.timelineMinValue && !payload.timelineMaxValue)) {
    return null;
  }

  const minValue = payload.timelineMinValue ?? payload.timelineMaxValue ?? 0;
  const maxValue = payload.timelineMaxValue ?? payload.timelineMinValue ?? 0;
  const minMinutes = Math.round(minValue * unitMinutes);
  const maxMinutes = Math.round(maxValue * unitMinutes);
  const unitLabel = payload.timelineUnit ?? "HOUR";
  const labelUnit = unitLabel.toLowerCase() + (maxValue > 1 || minValue > 1 ? "s" : "");
  const label = minValue === maxValue ? `${minValue} ${labelUnit}` : `${minValue}-${maxValue} ${labelUnit}`;

  return {
    timelineMinMinutes: Math.min(minMinutes, maxMinutes),
    timelineMaxMinutes: Math.max(minMinutes, maxMinutes),
    repairTimeline: label,
  };
}

export async function updateJobAction(formData: FormData) {
  const { session, user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const permissionUser = { role: user.role, permissions: user.permissions };
  // FRONT_DESK users are read-only by default (they create jobs, not edit them).
  // Exception: users who have been granted specific elevated permissions
  // (billing entry or technician assignment) pass through to those gates.
  const isReadOnlyIntake =
    user.role === "FRONT_DESK" &&
    !can.editDiagnosis(permissionUser) &&
    !can.approveInvoices(permissionUser) &&
    !can.assignJobs(permissionUser);
  if (isReadOnlyIntake) {
    return { error: "Intake is read-only after job creation." };
  }
  const hasPartsNeededField = formData.has("partsNeeded");
  const hasDiagnosisNotesField = formData.has("diagnosisNotes");
  const hasExternalDiagnosisField = formData.has("externalDiagnosis");
  const hasWorkDoneField = formData.has("workDone");
  const hasPartsReplacedField = formData.has("partsReplaced");
  const hasStatusNoteField = formData.has("statusNote");
  const hasWorkflowReasonField = formData.has("workflowReason");
  const hasCommunicationStatusField = formData.has("communicationStatus");
  const hasClientConversationNoteField = formData.has("clientConversationNote");
  if ((hasWorkDoneField || hasPartsReplacedField) && !can.editRepairLog(permissionUser)) {
    const sw = await loadScreenWords(orgId);
    return { error: sw.staged ? `The work log is written by the ${sw.worker}. You can read it but not change it.` : "The repair log is written by the technician. You can read it but not change it." };
  }
  const parsed = updateSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  }

  const payload = parsed.data;
  const selectExisting = {
    id: true,
    updatedAt: true,
    status: true,
    stageKey: true,
    assignedToId: true,
    repairPath: true,
    // billing + payouts
    clientBill: true,
    clientPaid: true,
    completedAt: true,
    vatApplicable: true,
    externalTechFee: true,
    externalTechBill: true,
    externalPaymentRef: true,
    // workflow + comms
    communicationStatus: true,
    clientConversationNote: true,
    workflowReason: true,
    statusNote: true,
    // diagnosis + repair
    diagnosisNotes: true,
    externalDiagnosis: true,
    partsNeeded: true,
    workDone: true,
    partsReplaced: true,
    // timeline
    repairTimeline: true,
    timelineNote: true,
    // approval fields (used by status transitions)
    clientApproved: true,
    approvalDate: true,
    serviceType: true,
  } as const;

  const existing = await prisma.job.findUnique({
    where: { id: payload.jobId, orgId, ...branchWhere(user) },
    select: selectExisting,
  });
  if (!existing) {
    return { error: "Job not found" };
  }
  const existingServiceType = existing.serviceType;

  if (payload.expectedUpdatedAt) {
    const expectedDate = new Date(payload.expectedUpdatedAt);
    if (!Number.isNaN(expectedDate.getTime())) {
      const expected = expectedDate.toISOString();
      const actual = existing.updatedAt.toISOString();
      if (expected !== actual) {
        return {
          error:
            "This job changed since you opened it. Refresh and review latest updates before saving.",
        };
      }
    }
  }

  // A business with trade stages moves a job by its stage list; repair keeps
  // the status table in lib/jobs/lifecycle.ts. Either way the status a move
  // lands on is set in payload.nextStatus, so everything below is the same.
  const trade = await loadOrgTrade(orgId);
  let nextStageKey: string | undefined;
  if (trade.stages) {
    const stageJob = { stageKey: existing.stageKey, status: existing.status };
    if (payload.nextStage) {
      const check = checkStageMove(trade.stages, stageJob, payload.nextStage, permissionUser);
      if (!check.ok) {
        return {
          error: check.error === "FORBIDDEN" ? "You do not have permission for this status change" : "Invalid status transition",
        };
      }
      nextStageKey = check.stage.key;
      payload.nextStatus = check.changesStatus ? check.status : undefined;
    } else if (payload.nextStatus && payload.nextStatus !== existing.status) {
      if (payload.nextStatus === JobStatus.CLOSED) {
        if (!mayCancel(stageJob, permissionUser)) {
          return { error: "You do not have permission for this status change" };
        }
      } else {
        // A screen that names a status rather than a stage: the reachable
        // stage that sits on it.
        // Delivered (handed over with money still owed, as a field delivery
        // does) is finished: it lands on the trade's finishing stage.
        const phase = payload.nextStatus === JobStatus.DELIVERED ? JobStatus.COMPLETED : payload.nextStatus;
        const stage = nextStages(trade.stages, stageJob, permissionUser).find((s) => s.phase === phase);
        if (!stage) return { error: "Invalid status transition" };
        nextStageKey = stage.key;
      }
    }
  } else if (payload.nextStatus) {
    const refusal = checkJobMove(existing.status, payload.nextStatus, permissionUser);
    if (refusal === "INVALID_TRANSITION") {
      return { error: "Invalid status transition" };
    }
    if (refusal === "FORBIDDEN") {
      return { error: "You do not have permission for this status change" };
    }
    // The price this save leaves on the job: the one typed in, if this user
    // may set it, else the one already saved.
    const priceAfter = typeof payload.clientBill === "number" && can.approveInvoices(permissionUser)
      ? payload.clientBill
      : (existing as { clientBill?: number | null }).clientBill;
    if (needsPriceFirst(existing.status, payload.nextStatus, priceAfter)) {
      return { error: NEEDS_PRICE_MESSAGE };
    }
  }

  if (payload.nextStatus === JobStatus.COMPLETED) {
    const incomingClientBill = typeof payload.clientBill === "number" ? payload.clientBill : undefined;
    const existingClientBill =
      typeof (existing as { clientBill?: number | null }).clientBill === "number"
        ? (existing as { clientBill?: number }).clientBill
        : typeof (existing as { finalCost?: number | null }).finalCost === "number"
          ? (existing as { finalCost?: number }).finalCost
          : undefined;
    const hasFinalCostAfterUpdate =
      typeof existingClientBill === "number" || typeof incomingClientBill === "number";

    if (!hasFinalCostAfterUpdate) {
      return {
        error:
          "Set the client's bill on the Money tab before you hand this over.",
      };
    }

    // Margin guard: a completed job must not bill below its technician cost
    // (fee override wins, else the submitted bill — the Repair Margin basis).
    // In-house jobs record no tech cost and are unaffected.
    const finalBill = incomingClientBill ?? existingClientBill;
    if (typeof finalBill === "number") {
      const techBillRow = await prisma.job
        .findUnique({ where: { id: existing.id }, select: { externalTechFee: true, externalTechBill: true } })
        .catch(() => null);
      const fee = typeof payload.externalTechFee === "number" ? payload.externalTechFee : techBillRow?.externalTechFee;
      const submitted = techBillRow?.externalTechBill;
      if (jobBillBelowCost({ clientBill: finalBill, externalTechFee: fee, externalTechBill: submitted })) {
        const cost = typeof fee === "number" && fee > 0 ? fee : submitted;
        return {
          error: can.viewCosts(permissionUser)
            ? `Cannot complete job below cost. The bill of ${finalBill.toLocaleString()} is under the technician cost of ${Number(cost).toLocaleString()}.`
            : `Cannot complete this job: the bill of ${finalBill.toLocaleString()} is below what the work cost.`,
        };
      }
    }
  }

  const canBypassAssignmentForPricing = can.approveInvoices(permissionUser);
  if (
    (user.role === "TECHNICIAN_EXTERNAL" || user.role === "TECHNICIAN_INTERNAL") &&
    existing.assignedToId !== session.user.id &&
    !canBypassAssignmentForPricing
  ) {
    return { error: "Forbidden" };
  }

  const payoutChangeRequested =
    payload.externalTechFee !== undefined ||
    payload.externalPaymentRef !== undefined;
  const canManagePayouts = user.role === "ADMIN" || can.reviewExternalBills(permissionUser);

  const adminFinancialChangeRequested =
    payload.clientBill !== undefined || payload.vatApplicable !== undefined;

  if (adminFinancialChangeRequested && !can.approveInvoices(permissionUser)) {
    return { error: "Only authorized invoice approvers can update client billing controls." };
  }

  if (payoutChangeRequested && !canManagePayouts) {
    return { error: "Only authorized finance users can update payout controls." };
  }

  // Lock once invoiced (owner 2026-12-08): an issued invoice fixes the bill
  // and its VAT.
  if (typeof payload.clientBill === "number" && payload.clientBill < Number(existing.clientBill ?? 0) - 0.005 && !can.changePrices(user)) {
    return { error: "You are not allowed to lower a price." };
  }
  const billChanging =
    (typeof payload.clientBill === "number" && payload.clientBill !== existing.clientBill) ||
    (user.role === "ADMIN" && payload.vatApplicable !== undefined && (payload.vatApplicable === "true") !== existing.vatApplicable);
  if (billChanging) {
    const lockedBy = await jobBillLock(prisma, orgId, existing.id);
    if (lockedBy) return { error: BILL_LOCKED_MESSAGE(lockedBy) };
  }

  // Lock after a payout (owner 2026-12-08): what the technician was paid stays
  // measured against the cost it was paid for.
  const techCostChanging =
    (typeof payload.externalTechBill === "number" && payload.externalTechBill !== existing.externalTechBill) ||
    (canManagePayouts && typeof payload.externalTechFee === "number" && payload.externalTechFee !== existing.externalTechFee);
  if (techCostChanging && (await techCostLocked(prisma, orgId, existing.id))) {
    return { error: TECH_COST_LOCKED_MESSAGE };
  }

  // An outside technician's bill is theirs to revise until the estimate goes
  // to the client; from then on only staff change it (owner, 2026-12-17, AL1b).
  if (
    user.role === "TECHNICIAN_EXTERNAL" &&
    typeof payload.externalTechBill === "number" &&
    payload.externalTechBill !== existing.externalTechBill &&
    !techBillOpen(existing.status)
  ) {
    return { error: "Your bill is fixed once the estimate is sent. Ask the office to change it." };
  }

  const data: Record<string, unknown> = {};
  const timeline = buildTimeline(payload);

  if (user.role === "TECHNICIAN_EXTERNAL") {
    if (hasExternalDiagnosisField) {
      data.externalDiagnosis = sanitizeOptionalText(payload.externalDiagnosis) || null;
    }
    if (hasPartsNeededField) {
      data.partsNeeded = sanitizeOptionalText(payload.partsNeeded) || null;
    }
    data.repairTimeline = timeline?.repairTimeline ?? (sanitizeOptionalText(payload.repairTimeline) || undefined);
    data.timelineMinMinutes = timeline?.timelineMinMinutes;
    data.timelineMaxMinutes = timeline?.timelineMaxMinutes;
    data.timelineConfidence = payload.timelineConfidence;
    data.timelineNote = sanitizeOptionalText(payload.timelineNote) || undefined;
    data.externalTechBill = payload.externalTechBill;
  } else {
    if (hasDiagnosisNotesField) {
      data.diagnosisNotes = sanitizeOptionalText(payload.diagnosisNotes) || null;
    }
    if (hasExternalDiagnosisField) {
      data.externalDiagnosis = sanitizeOptionalText(payload.externalDiagnosis) || null;
    }
    if (hasPartsNeededField) {
      data.partsNeeded = sanitizeOptionalText(payload.partsNeeded) || null;
    }
    if (hasStatusNoteField) {
      data.statusNote = sanitizeOptionalText(payload.statusNote) || null;
    }
    if (hasWorkflowReasonField) {
      data.workflowReason = payload.workflowReason ?? "NONE";
    }
    data.repairTimeline = timeline?.repairTimeline ?? (sanitizeOptionalText(payload.repairTimeline) || undefined);
    data.timelineMinMinutes = timeline?.timelineMinMinutes;
    data.timelineMaxMinutes = timeline?.timelineMaxMinutes;
    data.timelineConfidence = payload.timelineConfidence;
    data.timelineNote = sanitizeOptionalText(payload.timelineNote) || undefined;
    if (hasWorkDoneField) {
      data.workDone = sanitizeOptionalText(payload.workDone) || null;
    }
    if (hasPartsReplacedField) {
      data.partsReplaced = sanitizeOptionalText(payload.partsReplaced) || null;
    }
    data.externalTechBill = payload.externalTechBill;
    if (can.assignJobs(permissionUser) && payload.assignedToId !== undefined) {
      const assigneeId = payload.assignedToId.trim();
      // "__one_time__" is the "One-Time External..." sentinel from the select.
      // It used to fall through to the user lookup and reject the entire save
      // ("Invalid assignee"), losing notes/parts typed alongside it.
      if (assigneeId === "__one_time__" || assigneeId === "__one_time_current__") {
        // No assignment change — keep whatever is on the job now.
        data.assignedToId = existing.assignedToId ?? null;
        data.repairPath = existing.repairPath ?? null;
      } else if (!assigneeId) {
        data.assignedToId = null;
        data.repairPath = null; // Clear stale path when technician is removed
      } else {
        const assignee = await prisma.user.findFirst({
          where: {
            id: assigneeId,
            orgId,
            ...CAN_BE_GIVEN_WORK,
            role: { in: [Role.TECHNICIAN_INTERNAL, Role.TECHNICIAN_EXTERNAL] },
          },
          select: { id: true, role: true },
        });

        if (!assignee) {
          // Legacy-record guard: rather than rejecting the whole save because
          // one id no longer resolves, keep the current assignment. Only
          // genuinely new selections that fail validation should error.
          data.assignedToId = existing.assignedToId ?? null;
          data.repairPath = existing.repairPath ?? null;
        } else {
          // Software services are internal-only.
          if (existingServiceType !== "HARDWARE" && assignee.role === Role.TECHNICIAN_EXTERNAL) {
            return { error: "Software jobs cannot be assigned to external technicians." };
          }

          data.assignedToId = assignee.id;
          data.repairPath =
            assignee.role === Role.TECHNICIAN_EXTERNAL
              ? RepairPath.EXTERNAL
              : RepairPath.IN_HOUSE;
        }
      }
    }
    if (can.approveInvoices(permissionUser)) {
      data.clientBill = payload.clientBill;
    }
    if (canManagePayouts) {
      data.externalTechFee = payload.externalTechFee;
      if (user.role === "ADMIN" && payload.vatApplicable !== undefined) {
        data.vatApplicable = payload.vatApplicable === "true";
      }

      if (payload.externalPaymentRef !== undefined) {
        data.externalPaymentRef = sanitizeOptionalText(payload.externalPaymentRef) || null;
      }

      // externalPaid is not set here: a technician is paid by recording a
      // payout (lib/commercial/technician-payouts.ts, ADR-006).
    }
    // clientPaid is not set here: it follows the job's invoice, written by the
    // payment sync (lib/commercial/payment-sync.ts, ADR-006).
    if (user.role === "ADMIN" || user.role === "OPS" || can.assignJobs(permissionUser)) {
      if (payload.recommendationOption !== undefined) {
        data.recommendationOption = payload.recommendationOption;
      }
      if (hasCommunicationStatusField) {
        data.communicationStatus = payload.communicationStatus ?? existing.communicationStatus;
      }

      const nextClientConversationNote =
        hasClientConversationNoteField
          ? sanitizeOptionalText(payload.clientConversationNote) || null
          : existing.clientConversationNote;

      if (hasClientConversationNoteField) {
        data.clientConversationNote = nextClientConversationNote;
      }

      const communicationChanged =
        hasCommunicationStatusField &&
        (payload.communicationStatus ?? existing.communicationStatus) !== existing.communicationStatus;
      const conversationChanged =
        hasClientConversationNoteField && nextClientConversationNote !== existing.clientConversationNote;

      if (communicationChanged || conversationChanged) {
        data.lastClientContactAt = new Date();
      }
    }
  }

  // A status change sets its own fields (lib/jobs/transition.ts), saved in the
  // same update as the rest of the form.
  const moving = payload.nextStatus !== undefined && payload.nextStatus !== existing.status;
  if (moving) {
    Object.assign(
      data,
      await jobTransitionFields(orgId, existing, payload.nextStatus!, {
        workflowReason: payload.workflowReason,
        deliveryMethod: payload.deliveryMethod,
        deliveredTo: payload.deliveredTo,
        workDone: payload.workDone,
        clientBill: typeof data.clientBill === "number" ? data.clientBill : undefined,
      }),
    );
  }

  // A status move is written only if the status is still the one this save
  // started from: of two saves at once, the second finds it moved and stops,
  // so the client is not told twice (finding 75).
  const stageMoving = nextStageKey !== undefined && nextStageKey !== existing.stageKey;
  if (stageMoving) data.stageKey = nextStageKey;
  if (moving || stageMoving) {
    const claimed = await prisma.job.updateMany({
      where: { id: payload.jobId, orgId, status: existing.status, ...(trade.stages ? { stageKey: existing.stageKey } : {}) },
      data: { ...(moving ? { status: payload.nextStatus! } : {}), ...(stageMoving ? { stageKey: nextStageKey } : {}) },
    });
    if (!claimed.count) {
      return { error: "This job's status changed since you opened it. Refresh and review latest updates before saving." };
    }
  }
  const updated = await prisma.job.update({
    where: { id: payload.jobId, orgId },
    data,
  });

  await jobHistoryWrite(prisma, {
      orgId,
      jobId: updated.id,
      userId: session.user.id,
      action: data.status || stageMoving ? "STATUS_CHANGED" : "JOB_UPDATED",
      detail: JSON.stringify({
        requestedStatus: payload.nextStatus ?? null,
        fromStatus: existing.status,
        toStatus: data.status ?? existing.status,
        ...(stageMoving ? { fromStage: existing.stageKey, toStage: nextStageKey } : {}),
      }),
    });

  // What follows the move: invoices, parts, the client's message and the
  // status history (lib/jobs/transition.ts). Best-effort; the save stands.
  if (moving) {
    await afterJobTransition({
      orgId,
      jobId: payload.jobId,
      jobNumber: updated.jobNumber,
      from: existing.status,
      to: payload.nextStatus!,
      actorUserId: session.user.id,
      mayNameClient: user.role !== "TECHNICIAN_EXTERNAL",
      stage: stageMoving ? { from: existing.stageKey, to: nextStageKey! } : undefined,
    });
  } else if (stageMoving) {
    // A move between two stages on the same status: no status effects, but
    // the job's timeline shows the step.
    await writeJobStatusHistory({
      orgId,
      jobId: payload.jobId,
      fromStatus: existing.status,
      toStatus: existing.status,
      changedById: session.user.id,
      metadata: { fromStage: existing.stageKey, toStage: nextStageKey },
    });
    // The client hears of it only when their words for it change: cutting to
    // sewing is "In progress" both times, but sewing to fitting asks them in.
    const stages = trade.stages ?? [];
    const before = currentStage(stages, { stageKey: existing.stageKey, status: existing.status });
    const after = stages.find((s) => s.key === nextStageKey);
    if (after && before?.clientLabel !== after.clientLabel) {
      await notifyStageChange(orgId, payload.jobId, updated.jobNumber, existing.status).catch(() => null);
    }
  }

  const job =
    user.role === "TECHNICIAN_EXTERNAL"
      ? await prisma.job.findUnique({
          where: { id: payload.jobId, orgId },
          select: {
            id: true,
            jobNumber: true,
            status: true,
            assignedToId: true,
            brand: true,
            model: true,
            repairTimeline: true,
            timelineNote: true,
            assignedTo: { select: { id: true, name: true, role: true } },
          },
        })
      : await prisma.job.findUnique({
          where: { id: payload.jobId, orgId },
          select: {
            id: true,
            jobNumber: true,
            status: true,
            assignedToId: true,
            brand: true,
            model: true,
            repairTimeline: true,
            timelineNote: true,
            client: { select: { fullName: true, phone: true, organization: true } },
            assignedTo: { select: { id: true, name: true, role: true } },
          },
        });

  const statusChangedTo =
    payload.nextStatus && payload.nextStatus !== existing.status ? payload.nextStatus : undefined;

  // Echo the post-write timestamp: side-effects below bump updatedAt after
  // the check passed, so the client refreshes its token from this.
  const freshRow = await prisma.job
    .findUnique({ where: { id: payload.jobId, orgId }, select: { updatedAt: true } })
    .catch(() => null);
  const freshUpdatedAt = (freshRow?.updatedAt ?? existing.updatedAt).toISOString();

  if (!job) {
    console.error("[updateJobAction] job fetch after update returned null — notifications skipped", { jobId: existing.id });
    return {
      success: true,
      warn: "Job updated but post-update fetch failed — notifications may not have fired.",
      statusChangedTo,
      updatedAt: freshUpdatedAt,
    };
  }

  // Notifications must compare against the pre-update snapshot.
  // `job` is fetched after the update, so compare to `existing`.
  // Best-effort: a notify throw (provider, template, prefs) must never turn
  // a committed write into an error response, nor skip the history row.
  try {
    if (existing.assignedToId !== job.assignedToId && job.assignedToId) {
      await notifyJobAssigned(orgId, job.id, job.jobNumber, shownDeviceName(job.brand, job.model) || "Device", job.assignedToId);
    }

    // An outside technician's price for the work (finding 7).
    if (
      user.role === "TECHNICIAN_EXTERNAL" &&
      typeof payload.externalTechBill === "number" &&
      payload.externalTechBill > 0 &&
      payload.externalTechBill !== existing.externalTechBill
    ) {
      await notifyEstimateSubmitted(orgId, job.id, job.jobNumber, shownDeviceName(job.brand, job.model) || "Device", payload.externalTechBill);
    }

    if (existing.repairTimeline !== job.repairTimeline && job.repairTimeline) {
      await notifyTimelineUpdate(orgId, job.id, job.jobNumber, shownDeviceName(job.brand, job.model) || "Device", job.repairTimeline);
    }

    if (existing.timelineNote !== (job as typeof job & { timelineNote?: string | null }).timelineNote) {
      const nextNote = (job as typeof job & { timelineNote?: string | null }).timelineNote;
      if (nextNote) {
        await notifyDelayNote(orgId, job.id, job.jobNumber, shownDeviceName(job.brand, job.model) || "Device", nextNote);
      }
    }
  } catch (notifyError) {
    console.error("[updateJobAction] post-update notifications failed (write already committed)", { jobId: job.id, error: notifyError instanceof Error ? notifyError.message : notifyError });
  }

  revalidatePath(`/jobs/${payload.jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/technicians");
  revalidatePath("/dashboard");

  const resolvedStatusChangedTo =
    existing.status !== job.status ? job.status : statusChangedTo;

  return { success: true, statusChangedTo: resolvedStatusChangedTo, updatedAt: freshUpdatedAt };
}

export async function recordClientPaymentAction(formData: FormData) {
  const { session, user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
  const permissionUser = { role: user.role, permissions: user.permissions };
  if (!can.approveInvoices(permissionUser)) {
    return { error: "Forbidden" };
  }

  const parsed = recordClientPaymentSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid payment" };
  }

  const payload = parsed.data;

  const baseCurrency = org.baseCurrency;
  const currency = normalizeCurrency(payload.currency, baseCurrency);
  if (!isSupportedCurrency(currency)) {
    return { error: "Unsupported currency" };
  }
  const exchangeRateToBase = currency === baseCurrency ? null : (payload.exchangeRateToBase ?? null);
  if (currency !== baseCurrency) {
    if (!exchangeRateToBase || !Number.isFinite(exchangeRateToBase) || exchangeRateToBase <= 0) {
      return { error: `Exchange rate is required for ${currency} payments` };
    }
  }

  const job = await prisma.job.findUnique({
    where: { id: payload.jobId, orgId, ...branchWhere(user) },
    select: {
      id: true,
      jobNumber: true,
      status: true,
      clientBill: true,
      clientId: true,
      invoiceNumber: true,
      invoiceIssuedAt: true,
      externalTechBill: true,
      // Everything the invoice lines are composed from.
      brand: true,
      model: true,
      serviceType: true,
      issueDescription: true,
      vatApplicable: true,
      softwareOsInstall: true,
      softwareDriversUpdates: true,
      softwareDataBackupRestore: true,
      softwareAccountSetup: true,
      softwarePerformanceTune: true,
      softwareThirdPartyApps: true,
    },
  });
  if (!job) return { error: "Job not found" };
  const totalAmount = typeof job.clientBill === "number" ? job.clientBill : 0;
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return { error: "Set client bill before recording payment" };
  }

  if (payload.kind === "REFUND" && !can.undoSales(user)) return { error: "You are not allowed to give refunds." };
  // An adjustment settles the bill with no money in, which is a discount.
  if (payload.kind === "ADJUSTMENT" && !can.changePrices(user)) return { error: "You are not allowed to give a discount." };

  const rawMethod = String(payload.method ?? "CASH").trim();
  const safeMethod: PaymentMethod = (Object.values(PaymentMethod) as string[]).includes(rawMethod)
    ? (rawMethod as PaymentMethod)
    : PaymentMethod.OTHER;
  const reference = (payload.reference ?? "").trim();
  const note = sanitizeOptionalText(payload.note) || null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // The payment goes on the job's invoice, issued here if it does not exist
      // yet (lib/commercial/job-invoice.ts), in this same transaction.
      const issued = await issueJobInvoice({ orgId, jobId: job.id, actorUserId: session.user.id }, tx);
      if (!issued.ok) throw new Error(issued.error);
      const invoice = { id: issued.invoiceId, totalAmount };
      const safeInvoiceNumber = issued.invoiceNumber;

      // A refund is a Refund on the job's invoice, the same record every
      // other screen writes, under the same limit (issue #21). Older refunds
      // taken here are REFUND-kind payments; they stay and still count.
      if (payload.kind === "REFUND") {
        const refunded = await issueRefund(tx, {
          orgId,
          userId: session.user.id,
          baseCurrency,
          source: { type: "invoice", id: invoice.id },
          amount: payload.amount,
          currency,
          exchangeRateToBase,
          method: safeMethod,
          reference,
          note,
          description: `Refund on job invoice ${safeInvoiceNumber}`,
        });
        if (refunded.status === "OVER_LIMIT") {
          throw new Error(
            `That refund is more than has been paid on this bill. At most ${formatMoney(refunded.refundable, refunded.currency)} can be refunded.`,
          );
        }
        if (refunded.status !== "ISSUED" && refunded.status !== "DUPLICATE") throw new Error("This bill cannot be refunded.");
        const after = await syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency, actorUserId: session.user.id });
        if (refunded.status === "ISSUED") {
          await jobHistoryWrite(tx, {
              orgId,
              jobId: job.id,
              userId: session.user.id,
              action: "CLIENT_PAYMENT_RECORDED",
              detail: JSON.stringify({ amount: payload.amount, kind: "REFUND", method: safeMethod, reference: reference || null, paidAmount: after.paidAmount, refundId: refunded.refundId }),
            });
        }
        return { paidAmount: after.paidAmount, isPaid: after.isPaid, invoiceNumber: safeInvoiceNumber, deduped: refunded.status === "DUPLICATE" };
      }

      // Lock, balance check (after credit notes and refunds), duplicate
      // check, receipt and paid state: lib/commercial/invoice-payments.ts.
      // ADJUSTMENT is books-only: counted toward paid, no receipt or revenue.
      const recorded = await recordInvoicePayment(tx, {
        orgId,
        userId: session.user.id,
        baseCurrency,
        invoiceId: invoice.id,
        amount: payload.amount,
        currency,
        exchangeRateToBase,
        method: safeMethod,
        // Saved as the kind chosen (a deposit stays a deposit); a refund took the path above.
        kind: payload.kind,
        reference,
        note,
        allowOverpayment: payload.confirmOverpayment === "true",
        clientPaymentRef: reference || null,
      });
      if (recorded.status === "OVER_BALANCE") {
        throw new Error("This payment will overpay the client bill. Tick confirm overpayment if this is intentional.");
      }
      if (recorded.status === "RATE_REQUIRED") throw new Error(`Exchange rate is required for ${recorded.currency} payments`);
      if (recorded.status === "NOT_FOUND") throw new Error("This job's invoice could not be found, or it is void.");
      if (recorded.status === "DUPLICATE") {
        return { paidAmount: recorded.paidAmount, isPaid: recorded.isPaid, invoiceNumber: safeInvoiceNumber, deduped: true };
      }
      const { paidAmount, isPaid } = recorded;

      await jobHistoryWrite(tx, {
          orgId,
          jobId: job.id,
          userId: session.user.id,
          action: "CLIENT_PAYMENT_RECORDED",
          detail: JSON.stringify({ amount: payload.amount, kind: payload.kind, method: safeMethod, reference: reference || null, paidAmount }),
        });

      return { paidAmount, isPaid, invoiceNumber: safeInvoiceNumber, deduped: false };
    });

    revalidatePath(`/jobs/${job.id}`);
    revalidatePath("/documents/invoices");
    revalidatePath("/reports");
    revalidatePath("/dashboard");
    if (!result.deduped) {
      notifyPaymentReceived({
        orgId,
        // Client gets a confirmation for real payments only, not refunds.
        refund: payload.kind === "REFUND",
        jobId: job.id,
        jobNumber: job.jobNumber,
        amount: payload.amount,
        currency: org.baseCurrency,
        actorName: user.name ?? user.email ?? "Unknown",
      }).catch(() => {});
    }
    const freshUpdatedAt = await prisma.job
      .findUnique({ where: { id: job.id, orgId }, select: { updatedAt: true } })
      .then((r) => r?.updatedAt.toISOString())
      .catch(() => undefined);
    return { ok: true, ...result, updatedAt: freshUpdatedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to record payment";
    return { error: message };
  }
}

export async function recordTechnicianPayoutAction(formData: FormData) {
  try {
    const { session, user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "JOBS");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    const permissionUser = { role: user.role, permissions: user.permissions };
    if (!(user.role === "ADMIN" || can.reviewExternalBills(permissionUser))) return { error: "Forbidden" };

    const parsed = recordTechnicianPayoutSchema.safeParse(Object.fromEntries(formData.entries()));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid payout" };
    const payload = parsed.data;

    const job = await prisma.job.findUnique({
      where: { id: payload.jobId, orgId, ...branchWhere(user) },
      select: { id: true, jobNumber: true, externalTechBill: true, externalTechFee: true, assignedToId: true },
    });
    if (!job) return { error: "Job not found" };

    const rawMethod = String(payload.method ?? "CASH").trim();
    const safeMethod: PaymentMethod = (Object.values(PaymentMethod) as string[]).includes(rawMethod)
      ? (rawMethod as PaymentMethod)
      : PaymentMethod.OTHER;

    await prisma.$transaction(async (tx) => {
      // Lock the job first, then read. The ceiling, the payouts so far and the
      // double-submit guard used to be read before any lock, so two identical
      // payouts sent together (a double click, a retry) each saw none of the
      // other and both were recorded and posted (owner, 2026-12-20). The cost
      // is read again under the lock in case it changed since the page loaded.
      await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${job.id} AND "orgId" = ${orgId} FOR UPDATE`;
      const lockedJob = await tx.job.findFirst({
        where: { id: job.id, orgId },
        select: { externalTechBill: true, externalTechFee: true },
      });
      if (!lockedJob) throw new Error("Job not found");
      const technicianCost = resolveTechCost(lockedJob.externalTechFee, lockedJob.externalTechBill);
      const worker = (await loadScreenWords(orgId)).worker;
      // No cost on record requires explicit confirm. No catch on this read: on
      // Postgres a failed statement aborts the transaction, so a fallback here
      // would only hide the failure.
      const existingPayouts = await tx.technicianPayout.findMany({ where: { orgId, jobId: job.id }, select: { amount: true } });
      const alreadyPaid = existingPayouts.reduce((sum, p) => sum + p.amount, 0);
      if (technicianCost > 0 && alreadyPaid + payload.amount > technicianCost && payload.confirmOverpayment !== "true") {
        throw new Error(`This payout is higher than the ${worker} cost. Tick confirm overpayment if this is intentional.`);
      }
      if (!(technicianCost > 0) && payload.confirmOverpayment !== "true") {
        throw new Error(`No ${worker} cost is set for this job. Set the cost first, or tick confirm overpayment if this payout is intentional.`);
      }
      // Double-submit guard, same shape as the client-payment path.
      const dupPayout = await findRecentDuplicate(tx.technicianPayout, {
        orgId,
        jobId: job.id,
        amount: payload.amount,
        method: safeMethod,
      });
      if (dupPayout) {
        return;
      }
      // The payout, its ledger posting and the paid flag (ADR-006).
      const recorded = await recordTechnicianPayout(tx, {
        orgId,
        jobId: job.id,
        amount: payload.amount,
        method: safeMethod,
        actorUserId: session.user.id,
        reference: sanitizeOptionalText(payload.reference) || null,
        note: sanitizeOptionalText(payload.note) || null,
      });
      if (!recorded.ok) throw new Error(recorded.error);
      const paidTotal = recorded.paidTotal;
      await jobHistoryWrite(tx, {
          orgId,
          jobId: job.id,
          userId: session.user.id,
          action: "TECHNICIAN_PAYOUT_RECORDED",
          detail: JSON.stringify({ amount: payload.amount, method: safeMethod, technicianCost, paidTotal }),
        }).catch((err) => console.error("[recordTechnicianPayout] audit log failed:", err));
    });

    revalidatePath(`/jobs/${job.id}`);
    revalidatePath("/technicians/payouts");
    revalidatePath("/payout-followups");
    revalidatePath("/reports");
    revalidatePath("/dashboard");
    // Notify — resolve tech name asynchronously, don't block.
    // Scoped to the org: never resolve names across tenants.
    if (job.assignedToId) {
      prisma.user.findFirst({ where: { id: job.assignedToId, orgId }, select: { name: true } })
        .then((tech) => notifyPayoutGenerated({
          orgId,
          jobId: job.id,
          jobNumber: job.jobNumber,
          techName: tech?.name ?? "Technician",
          amount: payload.amount,
          actorName: user.name ?? user.email ?? "Unknown",
        }))
        .catch(() => {});
    }
    const freshUpdatedAt = await prisma.job
      .findUnique({ where: { id: job.id, orgId }, select: { updatedAt: true } })
      .then((r) => r?.updatedAt.toISOString())
      .catch(() => undefined);
    return { ok: true, updatedAt: freshUpdatedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to record technician payout";
    return { error: message };
  }
}

export async function updateOneTimeExternalAssignmentAction(formData: FormData) {
  const { session, user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const permissionUser = { role: user.role, permissions: user.permissions };

  if (!(user.role === "ADMIN" || user.role === "OPS" || can.assignJobs(permissionUser))) {
    return { error: "Forbidden" };
  }

  const parsed = oneTimeExternalSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  }

  const payload = parsed.data;
  const allowedOutsourceStatuses = new Set<JobStatus>([
    JobStatus.REFERRED,
    JobStatus.PENDING_EXTERNAL_ASSIGNMENT,
    JobStatus.ASSIGNED_ONE_TIME_EXTERNAL,
    JobStatus.IN_EXTERNAL_REPAIR,
    JobStatus.RETURNED_FROM_EXTERNAL,
    JobStatus.AWAITING_APPROVAL,
  ]);

  const existing = await prisma.job.findUnique({
    where: { id: payload.jobId, orgId, ...branchWhere(user) },
    select: { id: true, updatedAt: true, status: true, serviceType: true, externalTechFee: true },
  });

  if (!existing) {
    return { error: "Job not found" };
  }

  // The agreed cost is the job's technician cost (owner 2026-12-08): payouts,
  // the margin and Payables read it from the job. Locked once paid.
  // Someone who may not see costs has no box for them, and must not clear them.
  const seesCosts = can.viewCosts(permissionUser);
  const agreedCost = seesCosts && typeof payload.agreedRepairCost === "number" ? payload.agreedRepairCost : undefined;
  const agreedCostChanging = agreedCost !== undefined && agreedCost !== existing.externalTechFee;
  if (agreedCostChanging && (await techCostLocked(prisma, orgId, existing.id))) {
    return { error: TECH_COST_LOCKED_MESSAGE };
  }

  if (existing.serviceType !== "HARDWARE") {
    return { error: "Software jobs cannot be outsourced to one-time external technicians." };
  }

  if (payload.expectedUpdatedAt) {
    const expectedDate = new Date(payload.expectedUpdatedAt);
    if (!Number.isNaN(expectedDate.getTime())) {
      const expected = expectedDate.toISOString();
      const actual = existing.updatedAt.toISOString();
      if (expected !== actual) {
        return { error: "This job changed since you opened it. Refresh and try again." };
      }
    }
  }

  const nextStatus = payload.outsourcingStatus;
  if (nextStatus && !allowedOutsourceStatuses.has(nextStatus)) {
    return { error: "Invalid outsourcing status" };
  }

  const assignedAt = toMiddayUtcDate(payload.assignedDate);
  if (!assignedAt) {
    return { error: "Invalid assigned date" };
  }

  const expectedReturnAt = toMiddayUtcDate(payload.expectedReturnDate);
  const returnedAt = toMiddayUtcDate(payload.returnedDate);

  const baseAssignmentData = {
    technicianName: payload.technicianName.trim(),
    phone: payload.phone.trim(),
    specialization: sanitizeOptionalText(payload.specialization) || null,
    ...(seesCosts ? {
      agreedRepairCost: typeof payload.agreedRepairCost === "number" ? payload.agreedRepairCost : null,
      expectedPartsCost: typeof payload.expectedPartsCost === "number" ? payload.expectedPartsCost : null,
    } : {}),
    partsNotes: sanitizeOptionalText(payload.partsNotes) || null,
    assignedAt,
    expectedReturnAt,
    instructions: sanitizeOptionalText(payload.instructions) || null,
    progressNotes: sanitizeOptionalText(payload.progressNotes) || null,
    finalOutcome: sanitizeOptionalText(payload.finalOutcome) || null,
  };

  const createAssignmentData = {
    ...baseAssignmentData,
    returnedAt: returnedAt ?? null,
  };

  const updateAssignmentData: Record<string, unknown> = {
    ...baseAssignmentData,
  };

  // Only touch returnedAt when explicitly set, or when we are auto-marking the handover.
  if (returnedAt) {
    updateAssignmentData.returnedAt = returnedAt;
  }

  const jobUpdate: Record<string, unknown> = {
    repairPath: RepairPath.EXTERNAL,
    assignedToId: null,
    externalDiagnosis: sanitizeOptionalText(payload.instructions) || undefined,
    ...(agreedCostChanging ? { externalTechFee: agreedCost } : {}),
  };

  // The status this save moves the job to, if any. Checked up front with the
  // same rules as every other status change, so a refused move saves nothing.
  const moveTo = nextStatus ?? (existing.status === JobStatus.DIAGNOSING ? JobStatus.REFERRED : undefined);
  if (moveTo && moveTo !== existing.status) {
    const refusal = checkJobMove(existing.status, moveTo, permissionUser);
    if (refusal === "INVALID_TRANSITION") return { error: "Invalid status transition" };
    if (refusal === "FORBIDDEN") return { error: "You do not have permission for this status change" };
  }

  try {
    await prisma.$transaction([
      prisma.oneTimeExternalTechAssignment.upsert({
        where: { jobId: payload.jobId },
        create: { jobId: payload.jobId, ...createAssignmentData },
        update: updateAssignmentData,
      }),
      prisma.job.update({ where: { id: payload.jobId, orgId }, data: jobUpdate }),
      jobHistoryWrite(prisma, {
          orgId,
          jobId: payload.jobId,
          userId: session.user.id,
          action: "ONE_TIME_EXTERNAL_UPDATED",
          detail: JSON.stringify({ ...payload, assignedAt: payload.assignedDate }),
        }),
    ]);
  } catch (error) {
    console.error("[updateOneTimeExternalAssignment] save failed", { jobId: payload.jobId, error });
    return { error: "Failed to save one-time external assignment" };
  }

  // The status change goes through the lifecycle like any other: its fields,
  // the client's status message and the history row (issue #9). It used to be
  // written straight onto the job with none of those.
  if (moveTo && moveTo !== existing.status) {
    const moved = await transitionJob({
      orgId,
      jobId: payload.jobId,
      to: moveTo,
      actor: { id: session.user.id, role: user.role, permissions: user.permissions },
    });
    if (!moved.ok) return { error: moved.error };
  }

  revalidatePath(`/jobs/${payload.jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/dashboard");

  const freshUpdatedAt = await prisma.job
    .findUnique({ where: { id: payload.jobId, orgId }, select: { updatedAt: true } })
    .then((r) => r?.updatedAt.toISOString())
    .catch(() => undefined);

  return { success: true, updatedAt: freshUpdatedAt };
}

export async function markMessagesReadAction(jobId: string): Promise<void> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) return;

  const job = await prisma.job.findFirst({ where: { id: jobId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!job) return;

  await prisma.inboundMessage.updateMany({
    where: { jobId, orgId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });

  revalidatePath(`/jobs/${jobId}`);
}

export async function sendManualReplyAction(
  jobId: string,
  message: string
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) {
    return { success: false, error: "Not authorised" };
  }

  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 4000) {
    return { success: false, error: "Message must be between 1 and 4000 characters" };
  }

  const job = await prisma.job.findUnique({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { client: { select: { phone: true } } },
  });

  if (!job?.client?.phone) {
    return { success: false, error: "No client phone number on this job" };
  }

  await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: job.client.phone,
    body: trimmed,
    type: "STAFF_REPLY",
    jobId,
  });

  revalidatePath(`/jobs/${jobId}`);
  return { success: true };
}

async function sendPdfViaWhatsApp(opts: {
  jobId: string;
  userId: string;
  filename: string;
  clientPhone: string;
  caption: string;
  outboxBody: string;
  documentKind: WhatsAppDocumentKind;
  stampQuotedAt?: boolean;
  staffName: string;
  staffRole: string;
  auditAction: string;
  auditDetail: Record<string, string>;
  orgId: string;
  /** The approved message the PDF goes with, and its values. */
  approved?: { key: string; variables: Record<string, string> };
}): Promise<{ success: boolean; error?: string }> {
  const wording = opts.approved ? await approvedWording(opts.orgId, opts.approved.key, {
    customerName: (await prisma.job.findFirst({ where: { id: opts.jobId, orgId: opts.orgId }, select: { client: { select: { fullName: true } } } }))?.client.fullName ?? "there",
    ...opts.approved.variables,
  }) : null;
  const sent = await sendMessage({
    channel: "WHATSAPP",
    metaTemplateName: wording?.metaTemplateName,
    metaTemplateLanguage: wording?.metaTemplateLanguage,
    metaTemplateVars: wording?.metaTemplateVars,
    orgId: opts.orgId,
    to: opts.clientPhone,
    body: opts.outboxBody,
    type: "STAFF_REPLY",
    jobId: opts.jobId,
    attachment: { rebuildFromJob: {
      documentKind: opts.documentKind,
      filename: opts.filename,
      caption: opts.caption,
      staffName: opts.staffName,
      staffRole: opts.staffRole,
      staffUserId: opts.userId,
      stampQuotedAt: opts.stampQuotedAt,
      auditAction: opts.auditAction,
      auditDetail: opts.auditDetail,
    } },
  });

  revalidatePath(`/jobs/${opts.jobId}`);
  return sent.status === "SENT"
    ? { success: true }
    : { success: false, error: sent.error ?? (sent.status === "QUEUED" ? "Queued; it will be retried" : "Document send failed") };
}

/** Email sibling of {@link sendPdfViaWhatsApp}: the PDF is attached to the email. */
async function sendPdfViaEmail(opts: {
  jobId: string;
  userId: string;
  clientEmail: string;
  filename: string;
  subject: string;
  emailBody: string;
  documentKind: WhatsAppDocumentKind;
  stampQuotedAt?: boolean;
  staffName: string;
  staffRole: string;
  auditAction: string;
  auditDetail: Record<string, string>;
  orgId: string;
}): Promise<{ success: boolean; error?: string }> {
  const sent = await sendMessage({
    channel: "EMAIL",
    orgId: opts.orgId,
    to: opts.clientEmail,
    subject: opts.subject,
    body: opts.emailBody,
    type: "STAFF_REPLY",
    jobId: opts.jobId,
    attachment: { rebuildFromJob: {
      documentKind: opts.documentKind,
      filename: opts.filename,
      caption: opts.subject,
      staffName: opts.staffName,
      staffRole: opts.staffRole,
      staffUserId: opts.userId,
      stampQuotedAt: opts.stampQuotedAt,
      auditAction: opts.auditAction,
      auditDetail: opts.auditDetail,
    } },
  });

  revalidatePath(`/jobs/${opts.jobId}`);
  return sent.status === "SENT"
    ? { success: true }
    : { success: false, error: sent.error ?? (sent.status === "QUEUED" ? "Queued; it will be retried" : "Document send failed") };
}

/** Fetch the job's client email for an email send; returns "" when absent. */
async function jobClientEmail(jobId: string, orgId: string): Promise<string> {
  const job = await prisma.job
    .findFirst({ where: { id: jobId, orgId }, select: { client: { select: { email: true } } } })
    .catch(() => null);
  return job?.client?.email ?? "";
}

export async function sendQuotationViaWhatsAppAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  const issued = await issueJobQuotation({ orgId, jobId, actorUserId: user.id });
  if (!issued.ok) return { success: false, error: issued.error };
  const result = await generateQuotationBuffer(jobId, user.name, user.role, orgId);
  if (!result.ok) return { success: false, error: result.error };
  return sendPdfViaWhatsApp({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientPhone: result.clientPhone,
    caption: `Please find your quotation (${result.quotationNumber}) attached.`,
    outboxBody: `[Quotation PDF] ${result.quotationNumber}`,
    documentKind: "quotation",
    stampQuotedAt: true,
    staffName: user.name,
    staffRole: user.role,
    auditAction: "QUOTATION_SENT_WHATSAPP",
    auditDetail: { quotationNumber: result.quotationNumber },
    approved: { key: "QUOTATION_READY", variables: { quoteNumber: result.quotationNumber } },
  });
}

export async function issueJobInvoiceAction(
  jobId: string,
): Promise<{ success: true; invoiceNumber: string } | { success: false; error: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.approveInvoices({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };

  const result = await issueJobInvoiceForDocument({ orgId, jobId, actorUserId: user.id });
  if (!result.ok) return { success: false, error: result.error };

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/documents/invoices");
  revalidatePath("/dashboard");

  return { success: true, invoiceNumber: result.invoiceNumber };
}

// One-click delivery note straight from the job: reuse the job's invoice and
// the deliveredTo/deliveryMethod already captured at handover, so the user
// never leaves the job for /documents/delivery-notes and re-types data the
// system already has.
//
// The creation itself is createDeliveryNoteFromInvoice, shared with the
// documents page, the invoice page and the API route. This function used to
// mirror that logic by hand, which is how the four copies drifted: two grew a
// "fully paid" gate and this one did not, so whether a handover slip could be
// issued depended on which screen you started from. What stays here is the
// part that is genuinely the job's — who received the device and how it left.
export async function generateJobDeliveryNoteAction(
  jobId: string,
): Promise<{ success: boolean; error?: string; deliveryNoteNumber?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.approveInvoices({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    // Only what this function still decides. The line items, the existing-note
    // check and the fallback description all moved into the shared helper,
    // which reads them from the invoice itself.
    select: {
      deliveredTo: true,
      deliveryMethod: true,
      client: { select: { fullName: true } },
      invoice: { select: { id: true } },
    },
  });
  if (!job) return { success: false, error: "Job not found" };
  if (!job.invoice) return { success: false, error: "Generate the invoice first, then the delivery note." };

  const deliveredByName = user.name?.trim() || "Front desk";
  // The job knows who collected the device; the generic paths cannot.
  const receivedByName = job.deliveredTo?.trim() || job.client.fullName;

  try {
    const result = await createDeliveryNoteFromInvoice({
      orgId,
      invoiceId: job.invoice.id,
      actorUserId: user.id,
      deliveredByName,
      receivedByName,
      deliveryMethod: job.deliveryMethod,
    });
    if (!result.ok) return { success: false, error: result.error };

    // Idempotent on purpose: an invoice that already has a note returns that
    // note's number rather than a second document, so a double-tap is safe.
    if (!result.duplicate) {
      revalidatePath(`/jobs/${jobId}`);
      revalidatePath("/documents/delivery-notes");
    }
    return { success: true, deliveryNoteNumber: result.deliveryNoteNumber };
  } catch {
    return { success: false, error: "Could not create the delivery note. Please try again." };
  }
}

export async function sendInvoiceViaWhatsAppAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.approveInvoices({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  // A sent invoice is an issued one: it must reach receivables and the
  // client's statement (ADR-006).
  const issued = await issueJobInvoiceForDocument({ orgId, jobId, actorUserId: user.id });
  if (!issued.ok) return { success: false, error: issued.error };
  const result = await generateInvoiceBuffer(jobId, user.name, user.role, orgId);
  if (!result.ok) return { success: false, error: result.error };
  return sendPdfViaWhatsApp({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientPhone: result.clientPhone,
    caption: `Please find your invoice (${result.invoiceNumber}) attached.`,
    outboxBody: `[Invoice PDF] ${result.invoiceNumber}`,
    documentKind: "invoice",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "INVOICE_SENT_WHATSAPP",
    auditDetail: { invoiceNumber: result.invoiceNumber },
    approved: { key: "INVOICE_READY", variables: { invoiceNumber: result.invoiceNumber } },
  });
}

export async function sendJobCardViaWhatsAppAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.generateJobCards({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  const result = await generateJobCardBuffer(jobId, user.name, user.role, user.id, orgId);
  if (!result.ok) return { success: false, error: result.error };
  return sendPdfViaWhatsApp({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientPhone: result.clientPhone,
    caption: `Please find your job card (${result.documentNumber}) attached.`,
    outboxBody: `[Job Card PDF] ${result.documentNumber}`,
    documentKind: "job_card",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "JOB_CARD_SENT_WHATSAPP",
    auditDetail: { documentNumber: result.documentNumber },
  });
}

export async function sendAssessmentViaWhatsAppAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  // Only a published (client-visible) report may be sent to the customer.
  const result = await generateAssessmentBuffer({ orgId, jobId, requireClientVisible: true });
  if (!result.ok) return { success: false, error: result.error };

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: { jobNumber: true, client: { select: { phone: true } } },
  });
  const clientPhone = job?.client?.phone ?? "";
  if (!clientPhone) return { success: false, error: "This client has no phone number on file." };

  return sendPdfViaWhatsApp({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientPhone,
    caption: `Please find your assessment report (${job?.jobNumber ?? ""}) attached.`,
    outboxBody: `[Assessment PDF] ${job?.jobNumber ?? jobId}`,
    documentKind: "assessment",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "ASSESSMENT_SENT_WHATSAPP",
    auditDetail: { jobNumber: job?.jobNumber ?? "" },
  });
}

// ── Email counterparts: the PDF is attached to the email (Resend) ──

export async function sendQuotationViaEmailAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  const issued = await issueJobQuotation({ orgId, jobId, actorUserId: user.id });
  if (!issued.ok) return { success: false, error: issued.error };
  const result = await generateQuotationBuffer(jobId, user.name, user.role, orgId);
  if (!result.ok) return { success: false, error: result.error };
  const clientEmail = await jobClientEmail(jobId, orgId);
  if (!clientEmail) return { success: false, error: "This client has no email address on file." };
  return sendPdfViaEmail({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientEmail,
    subject: `Quotation ${result.quotationNumber}`,
    emailBody: `Please find your quotation (${result.quotationNumber}) attached.`,
    documentKind: "quotation",
    stampQuotedAt: true,
    staffName: user.name,
    staffRole: user.role,
    auditAction: "QUOTATION_SENT_EMAIL",
    auditDetail: { quotationNumber: result.quotationNumber },
  });
}

export async function sendInvoiceViaEmailAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.approveInvoices({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  // A sent invoice is an issued one: it must reach receivables and the
  // client's statement (ADR-006).
  const issued = await issueJobInvoiceForDocument({ orgId, jobId, actorUserId: user.id });
  if (!issued.ok) return { success: false, error: issued.error };
  const result = await generateInvoiceBuffer(jobId, user.name, user.role, orgId);
  if (!result.ok) return { success: false, error: result.error };
  const clientEmail = await jobClientEmail(jobId, orgId);
  if (!clientEmail) return { success: false, error: "This client has no email address on file." };
  return sendPdfViaEmail({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientEmail,
    subject: `Invoice ${result.invoiceNumber}`,
    emailBody: `Please find your invoice (${result.invoiceNumber}) attached.`,
    documentKind: "invoice",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "INVOICE_SENT_EMAIL",
    auditDetail: { invoiceNumber: result.invoiceNumber },
  });
}

export async function sendJobCardViaEmailAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS"].includes(user.role) && !can.generateJobCards({ role: user.role, permissions: user.permissions })) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  const result = await generateJobCardBuffer(jobId, user.name, user.role, user.id, orgId);
  if (!result.ok) return { success: false, error: result.error };
  const clientEmail = await jobClientEmail(jobId, orgId);
  if (!clientEmail) return { success: false, error: "This client has no email address on file." };
  return sendPdfViaEmail({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientEmail,
    subject: `Job card ${result.documentNumber}`,
    emailBody: `Please find your job card (${result.documentNumber}) attached.`,
    documentKind: "job_card",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "JOB_CARD_SENT_EMAIL",
    auditDetail: { documentNumber: result.documentNumber },
  });
}

export async function sendAssessmentViaEmailAction(
  jobId: string,
): Promise<{ success: boolean; error?: string }> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!["ADMIN", "OPS", "FRONT_DESK"].includes(user.role)) {
    return { success: false, error: "Not authorised" };
  }
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found" };
  const result = await generateAssessmentBuffer({ orgId, jobId, requireClientVisible: true });
  if (!result.ok) return { success: false, error: result.error };
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: { jobNumber: true, client: { select: { email: true } } },
  });
  const clientEmail = job?.client?.email ?? "";
  if (!clientEmail) return { success: false, error: "This client has no email address on file." };
  return sendPdfViaEmail({
    jobId, userId: user.id, orgId,
    filename: result.filename, clientEmail,
    subject: `Assessment report ${job?.jobNumber ?? ""}`,
    emailBody: `Please find your assessment report (${job?.jobNumber ?? ""}) attached.`,
    documentKind: "assessment",
    staffName: user.name,
    staffRole: user.role,
    auditAction: "ASSESSMENT_SENT_EMAIL",
    auditDetail: { jobNumber: job?.jobNumber ?? "" },
  });
}

/**
 * A cancelled trade job whose bill still asks for money: a manager clears it
 * with the same credit a manager's cancel issues (lib/trades/cancel-credit).
 * For jobs cancelled before that credit existed, or by a technician.
 */
export async function clearCancelledBillAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
  const jobId = String(formData.get("jobId") ?? "");
  const job = await prisma.job.findFirst({ where: { id: jobId, orgId, status: "CLOSED" }, select: { id: true, jobNumber: true } });
  if (!job) return { ok: false, error: "This job is not cancelled." };
  const result = await creditCancelledTradeJob({ orgId, jobId: job.id, actorUserId: user.id });
  if (result === "NOT_ALLOWED") return { ok: false, error: "Only a manager can clear a cancelled job's bill." };
  if (result === "FAILED") return { ok: false, error: "The bill could not be cleared. Try again, or credit the invoice from Credit notes." };
  if (result !== "CREDITED") return { ok: false, error: "This job has no open invoice to clear." };
  revalidatePath(`/jobs/${job.jobNumber}`);
  revalidatePath(`/jobs/${job.id}`);
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  return { ok: true };
}
