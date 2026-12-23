"use server";

import { assertModule } from "@/lib/module-access";
import { revalidatePath } from "next/cache";

import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { linkRef } from "@/lib/routing/short-ref";
import { toggleCheck } from "@/lib/trades/checklists";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { stageChecklist } from "@/lib/trades/stage-tools";
import { notifyAppointmentBooked } from "@/lib/trades/reminders";
import { loadOrgZone } from "@/lib/org-zone";
import { zonedInstant } from "@/lib/zoned-time";
import { Prisma } from "@prisma/client";
import { BILL_LOCKED_MESSAGE, issueJobInvoice, jobBillLock } from "@/lib/commercial/job-invoice";
import { MAX_PASS_THROUGH, passThroughTotal, readPassThrough } from "@/lib/trades/pass-through";
import { approveWaitingStage } from "@/lib/trades/client-approval";
import { INSURER_APPROVAL, readInsurerApproval } from "@/lib/trades/insurer";
import { intakeAnswerRows } from "@/lib/trades/intake";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { jobHistoryWrite } from "@/lib/audit/record";
import { formatMoney } from "@/lib/currency";

/**
 * Tick or untick one item of the checklist at a job's stage (trade
 * workspaces). The tick is kept on the job and in its history.
 */
export async function setStageCheckAction(jobId: string, stageKey: string, item: string, checked: boolean): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (user.role === "TECHNICIAN_EXTERNAL" || !(can.createJob(user) || can.editDiagnosis(user))) return { ok: false, error: "You cannot change this checklist." };

  const workspace = tradeWorkspace(org.tradeKey);
  const trade = await loadOrgTrade(orgId);
  const items = stageChecklist(trade.stages?.find((s) => s.key === stageKey), workspace);
  if (!items.includes(item)) return { ok: false, error: "That item is not on this checklist." };

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, jobNumber: true, status: true, stageChecks: true },
  });
  if (!job) return { ok: false, error: "Job not found." };

  const next = toggleCheck(job.stageChecks, stageKey, item, checked);
  await prisma.job.update({ where: { id: job.id, orgId }, data: { stageChecks: next } });
  await writeJobStatusHistory({
    orgId,
    jobId: job.id,
    fromStatus: job.status,
    toStatus: job.status,
    changedById: user.id,
    reason: `${checked ? "Ticked" : "Unticked"}: ${item}`,
    metadata: { checklist: stageKey, item, checked },
  });
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  return { ok: true };
}

type ActionResult = { ok: boolean; error?: string };

/** The job, read for a change from its page, with the caller allowed to make it. */
async function jobForChange(jobId: string, select: Record<string, true> = {}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (user.role === "TECHNICIAN_EXTERNAL" || !(can.createJob(user) || can.editDiagnosis(user))) return { error: "You cannot change this job." } as const;
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, jobNumber: true, status: true, ...select },
  });
  if (!job) return { error: "Job not found." } as const;
  return { user, orgId, org, job, workspace: tradeWorkspace(org.tradeKey) } as const;
}

/**
 * Book (or clear) the job's appointment, such as a tailor's fitting, as a
 * date and time in the business's own zone. The client hears of it.
 */
export async function setAppointmentAction(jobId: string, local: string | null): Promise<ActionResult> {
  const ctx = await jobForChange(jobId);
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { user, orgId, job, workspace } = ctx;
  if (!workspace?.appointment) return { ok: false, error: "This business does not book appointments on jobs." };

  let at: Date | null = null;
  if (local) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
    if (!m) return { ok: false, error: "Pick a date and a time." };
    at = zonedInstant(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), 0, 0, await loadOrgZone(orgId));
    const now = Date.now();
    if (at.getTime() < now - 86_400_000 || at.getTime() > now + 366 * 86_400_000) return { ok: false, error: "Pick a time within the next year." };
  }
  await prisma.job.update({ where: { id: job.id, orgId }, data: { appointmentAt: at } });
  const label = workspace.appointment.label;
  await writeJobStatusHistory({
    orgId,
    jobId: job.id,
    fromStatus: job.status,
    toStatus: job.status,
    changedById: user.id,
    reason: at ? `${label.charAt(0).toUpperCase() + label.slice(1)} booked` : `${label.charAt(0).toUpperCase() + label.slice(1)} cleared`,
    metadata: { appointmentAt: at?.toISOString() ?? null },
  });
  if (at) await notifyAppointmentBooked(orgId, job.id, at, label).catch(() => false);
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  return { ok: true };
}

/**
 * Save the costs paid for the client and passed on at cost (a clearing
 * agent's duty and taxes). The job's bill moves by the change in their total,
 * so the business's own fee stays as it was; the invoice prints each cost as
 * its own line with no VAT. Refused once the invoice fixes the bill.
 */
export async function setPassThroughCostsAction(jobId: string, rows: { label: string; amount: number | string }[]): Promise<ActionResult> {
  const ctx = await jobForChange(jobId, { clientBill: true, passThroughCosts: true });
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { user, orgId, job, workspace } = ctx;
  if (!workspace?.passThrough) return { ok: false, error: "This business does not pass costs through on its jobs." };
  if (!can.approveInvoices(user)) return { ok: false, error: "Only someone who approves invoices can change the bill." };

  const lockedBy = await jobBillLock(prisma, orgId, job.id);
  if (lockedBy) return { ok: false, error: BILL_LOCKED_MESSAGE(lockedBy) };

  const before = readPassThrough((job as { passThroughCosts?: unknown }).passThroughCosts);
  const after = readPassThrough(Array.isArray(rows) ? rows.slice(0, MAX_PASS_THROUGH) : []);
  const bill = Number((job as { clientBill?: number | null }).clientBill ?? 0);
  const nextBill = Math.round((bill - passThroughTotal(before) + passThroughTotal(after)) * 100) / 100;
  if (nextBill < bill - 0.005 && !can.changePrices(user)) return { ok: false, error: "You are not allowed to lower a price." };
  if (nextBill < passThroughTotal(after)) return { ok: false, error: "The bill would be less than the costs passed on." };

  await prisma.job.update({
    where: { id: job.id, orgId },
    data: { passThroughCosts: after.length ? after : Prisma.DbNull, clientBill: nextBill > 0 ? nextBill : null },
  });
  // An invoice issued for a deposit follows the bill, line by line.
  const hasInvoice = await prisma.invoice.count({ where: { orgId, jobId: job.id, status: { not: "VOID" } } });
  if (hasInvoice) await issueJobInvoice({ orgId, jobId: job.id, actorUserId: user.id }).catch(() => null);
  await writeJobStatusHistory({
    orgId,
    jobId: job.id,
    fromStatus: job.status,
    toStatus: job.status,
    changedById: user.id,
    reason: after.length ? `Costs passed on: ${after.map((c) => c.label).join(", ")}` : "Costs passed on cleared",
    metadata: { passThrough: after, clientBill: nextBill },
  });
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  return { ok: true };
}

/**
 * Record an insurer's approval of the work on a job (a garage's insurance
 * job). Staff who approve quotations or invoices type in what the insurer
 * said: who, their reference, and the amount they approved. The job moves on
 * from the stage that waits for approval, exactly as the client's own yes
 * would move it, and the answer stays on the job for its claim pack.
 */
export async function recordInsurerApprovalAction(
  jobId: string,
  input: { insurer: string; reference: string; amount: number | string | null },
): Promise<ActionResult> {
  const ctx = await jobForChange(jobId, { intakeDetails: true });
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { user, orgId, job, workspace } = ctx;
  if (!workspace?.insurerApproval) return { ok: false, error: "This business does not record insurer approvals." };
  if (!(can.approveQuotations(user) || can.approveInvoices(user))) return { ok: false, error: "Only someone who approves quotations can record this." };

  const insurer = String(input.insurer ?? "").trim().slice(0, 120);
  const reference = String(input.reference ?? "").trim().slice(0, 120);
  if (!insurer) return { ok: false, error: "Type the insurer's name." };
  if (!reference) return { ok: false, error: "Type the insurer's reference or claim number." };
  const rawAmount = input.amount === null || input.amount === "" ? null : Number(input.amount);
  if (rawAmount !== null && (!Number.isFinite(rawAmount) || rawAmount < 0)) return { ok: false, error: "The approved amount must be a number." };

  const answers = { ...((job as { intakeDetails?: unknown }).intakeDetails as Record<string, unknown> | null ?? {}) };
  if (!String(answers.insurer ?? "").trim()) answers.insurer = insurer;
  if (!String(answers.claimNumber ?? "").trim()) answers.claimNumber = reference;
  answers[INSURER_APPROVAL] = {
    insurer,
    reference,
    amount: rawAmount,
    at: new Date().toISOString(),
    by: user.name ?? null,
  };

  const result = await approveWaitingStage(job.id, {
    by: "insurer",
    orgId,
    actorUserId: user.id,
    insurer,
    reference,
    extra: { intakeDetails: answers as Prisma.InputJsonValue },
  });
  if (!result.ok) return result;
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  return { ok: true };
}

const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/**
 * Email a garage's claim pack to the insurer (staging assessment, round 3):
 * the claim, the vehicle as booked in, the assessment and the quotation lines
 * in the message, with the quotation's PDF attached when the job has one. The
 * address is the one staff type on the claim pack page. It goes through the
 * outbox, so the job's Messages tab and the outbox page show it.
 */
export async function sendClaimPackAction(jobId: string, to: string): Promise<ActionResult> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.viewFinancials(user)) return { ok: false, error: "Only someone who sees the job's money can send its claim pack." };
  const workspace = tradeWorkspace(org.tradeKey);
  if (!workspace?.insurerApproval) return { ok: false, error: "This business does not send claim packs." };
  const address = String(to ?? "").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(address) || address.length > 200) return { ok: false, error: "Type the insurer's email address." };

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, jobNumber: true, intakeDetails: true, issueDescription: true, diagnosisNotes: true, recommendedRepair: true },
  });
  if (!job) return { ok: false, error: "Job not found." };
  const quotation = await prisma.quotation.findFirst({
    where: { orgId, jobId: job.id, status: { in: ["SENT", "ACCEPTED", "DRAFT"] } },
    orderBy: { createdAt: "desc" },
    select: { quoteNumber: true, currency: true, totalAmount: true, items: { select: { description: true, quantity: true, lineTotal: true }, orderBy: { createdAt: "asc" } } },
  });

  const trade = await loadOrgTrade(orgId);
  const answers = (job.intakeDetails ?? {}) as Record<string, unknown>;
  const approval = readInsurerApproval(job.intakeDetails);
  const claimNumber = String(answers.claimNumber ?? "").trim() || approval?.reference || "";
  const money = (v: number | null | undefined) => formatMoney(Number(v ?? 0), quotation?.currency ?? org.baseCurrency);
  const lines = [
    `Claim pack from ${org.name ?? "the garage"} for job ${job.jobNumber}${claimNumber ? `, claim ${claimNumber}` : ""}.`,
    "",
    "Vehicle as booked in:",
    ...intakeAnswerRows(trade.template.intakeFields, job.intakeDetails).map((r) => `${r.label}: ${r.value}`),
    ...(job.issueDescription ? ["", `Reported: ${job.issueDescription}`] : []),
    ...(job.diagnosisNotes ? ["", `Assessment: ${job.diagnosisNotes}`] : []),
    ...(job.recommendedRepair ? ["", `Work proposed: ${job.recommendedRepair}`] : []),
    ...(quotation
      ? [
          "",
          `Quotation ${quotation.quoteNumber}:`,
          ...quotation.items.map((i) => `${i.description} x ${i.quantity}: ${money(i.lineTotal)}`),
          `Total: ${money(quotation.totalAmount)}`,
          "",
          "The quotation is attached as a PDF.",
        ]
      : []),
  ];
  const subject = `Claim pack: job ${job.jobNumber}${claimNumber ? `, claim ${claimNumber}` : ""}`;

  const sent = await sendMessage({
    channel: "EMAIL",
    to: address,
    subject,
    body: lines.join("\n"),
    orgId,
    jobId: job.id,
    type: "CLAIM_PACK_SENT",
    ...(quotation
      ? {
          attachment: {
            rebuildFromJob: {
              documentKind: "quotation" as const,
              filename: `Quotation-${quotation.quoteNumber}.pdf`,
              caption: subject,
              staffName: user.name ?? "Staff",
              staffRole: user.role,
              staffUserId: user.id,
              auditAction: "CLAIM_PACK_SENT",
              auditDetail: { to: address, quotationNumber: quotation.quoteNumber },
            },
          },
        }
      : {}),
  });
  await jobHistoryWrite(prisma, {
    orgId,
    jobId: job.id,
    userId: user.id,
    action: "CLAIM_PACK_SENT",
    detail: JSON.stringify({ to: address, outboxId: sent.outboxId, status: sent.status }),
  });
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  if (sent.status === "FAILED") return { ok: false, error: `The claim pack did not send: ${sent.error ?? "the email could not be delivered"}. It is on the outbox page to try again.` };
  return { ok: true };
}
