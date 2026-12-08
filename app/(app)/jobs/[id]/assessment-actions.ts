"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { generateAssessmentDraft } from "@/lib/ai/assessment";
import { flashError } from "@/lib/flash";
import { canManageJobAssessment, type AssessmentNeed } from "./assessment-access";

async function requireStaff(jobId: string, need: AssessmentNeed = "assess") {
  const ctx = await requireOrgSession();
  await assertModule(ctx.orgId, "JOBS");
  if (ctx.user.role === "TECHNICIAN_EXTERNAL") redirect("/jobs?error=External+technicians+cannot+manage+assessment+reports");
  const job = jobId
    ? await prisma.job.findFirst({ where: { id: jobId, orgId: ctx.orgId, ...branchWhere(ctx.user) }, select: { id: true, assignedToId: true } })
    : null;
  if (!job) redirect(flashError("/jobs", "Job not found."));
  const allowed = canManageJobAssessment(
    { id: ctx.user.id, role: ctx.user.role, permissions: ctx.user.permissions ?? [] },
    job,
    need,
  );
  if (!allowed) {
    redirect(flashError(`/jobs/${job.id}`, need === "approve"
      ? "You do not have permission to set the warranty."
      : "You do not have permission to manage this job's assessment."));
  }
  assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
  return ctx;
}

/** The job a report belongs to, so the report actions check that job's access. */
async function reportJobId(reportId: string): Promise<string> {
  if (!reportId) return "";
  const { orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  const report = await prisma.diagnosisReport.findFirst({ where: { id: reportId, orgId }, select: { jobId: true } });
  return report?.jobId ?? "";
}

/** Create an assessment report for the job — AI-drafted when available, else blank. Stays INTERNAL until published. */
export async function generateAssessmentAction(formData: FormData): Promise<void> {
  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) return;
  const { user, orgId } = await requireStaff(jobId);

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: {
      jobNumber: true, status: true, brand: true, model: true, deviceType: true, issueDescription: true,
      diagnosisNotes: true, externalDiagnosis: true, recommendedRepair: true, workDone: true,
      partsNeeded: true, technicianNotes: true,
    },
  });
  if (!job) return;

  // Require diagnosis + repair details before drafting (parts optional). Each
  // can come from more than one field depending on the workflow.
  const diagnosis = (job.diagnosisNotes ?? "").trim() || (job.externalDiagnosis ?? "").trim();
  const repairDetails = (job.recommendedRepair ?? "").trim() || (job.workDone ?? "").trim();
  if (!diagnosis || !repairDetails) {
    // The draft is generated from what is already on the job, so an empty
    // diagnosis means the button quietly did nothing at all.
    redirect(`/jobs/${jobId}?error=${encodeURIComponent("Record the diagnosis and the recommended repair on this job before drafting an assessment.")}`);
  }

  const ai = await generateAssessmentDraft({
    orgId,
    userId: user.id,
    // Status drives the tense: a report drafted before the work is written in
    // the future, one drafted after it in the past.
    job: { ...job, status: String(job.status), deviceType: String(job.deviceType), diagnosisNotes: diagnosis, recommendedRepair: repairDetails },
  });

  // An unpublished report nobody has written in yet is the one a failed draft
  // left behind. Fill that instead of stacking another report on top of it.
  const latest = await prisma.diagnosisReport.findFirst({
    where: { orgId, jobId },
    orderBy: { createdAt: "desc" },
    select: { id: true, visibility: true, findings: true, recommendedWork: true, riskNotes: true },
  });
  const emptyDraft = latest && latest.visibility === "INTERNAL"
    && !latest.findings?.trim() && !latest.recommendedWork?.trim() && !latest.riskNotes?.trim()
    ? latest
    : null;

  if (ai.ok) {
    const data = {
      summary: ai.draft.summary || `Assessment for ${job.jobNumber}`,
      findings: ai.draft.findings || null,
      recommendedWork: ai.draft.recommendedWork || null,
      riskNotes: ai.draft.riskNotes || null,
    };
    if (emptyDraft) {
      await prisma.diagnosisReport.update({ where: { id: emptyDraft.id }, data });
    } else {
      await prisma.diagnosisReport.create({ data: { orgId, jobId, authorId: user.id, visibility: "INTERNAL", ...data } });
    }
  } else if (!latest) {
    // No report yet: leave a blank one to write in by hand.
    await prisma.diagnosisReport.create({
      data: { orgId, jobId, authorId: user.id, visibility: "INTERNAL", summary: `Assessment for ${job.jobNumber}` },
    });
  }

  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "DiagnosisReport", entityId: jobId,
    action: "ASSESSMENT_DRAFTED", summary: ai.ok ? "AI-drafted assessment created" : `AI draft failed: ${ai.error}`,
  });
  revalidatePath(`/jobs/${jobId}`);
  // A failed draft used to save a blank report and say nothing, which looked
  // like the AI had ignored the diagnosis. Say why instead.
  if (!ai.ok) redirect(`/jobs/${jobId}?tab=assessment&error=${encodeURIComponent(ai.error)}`);
}

export async function updateAssessmentAction(formData: FormData): Promise<void> {
  const id = String(formData.get("reportId") ?? "").trim();
  if (!id) return;
  const jobId = await reportJobId(id);
  const { orgId } = await requireStaff(jobId);
  const report = await prisma.diagnosisReport.findFirst({ where: { id, orgId }, select: { id: true } });
  if (!report) return;

  await prisma.diagnosisReport.update({
    where: { id },
    data: {
      summary: String(formData.get("summary") ?? "").trim() || "Assessment",
      findings: String(formData.get("findings") ?? "").trim() || null,
      recommendedWork: String(formData.get("recommendedWork") ?? "").trim() || null,
      riskNotes: String(formData.get("riskNotes") ?? "").trim() || null,
    },
  });
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

/** Toggle a report between INTERNAL (staff-only) and CLIENT (customer-visible in the portal). */
export async function publishAssessmentAction(formData: FormData): Promise<void> {
  const id = String(formData.get("reportId") ?? "").trim();
  const makeVisible = String(formData.get("visible") ?? "") === "true";
  if (!id) return;
  const jobId = await reportJobId(id);
  const { user, orgId } = await requireStaff(jobId);
  const report = await prisma.diagnosisReport.findFirst({ where: { id, orgId }, select: { id: true } });
  if (!report) return;

  await prisma.diagnosisReport.update({ where: { id }, data: { visibility: makeVisible ? "CLIENT" : "INTERNAL" } });
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "DiagnosisReport", entityId: id,
    action: makeVisible ? "ASSESSMENT_PUBLISHED" : "ASSESSMENT_UNPUBLISHED",
    summary: makeVisible ? "Assessment made visible to the client" : "Assessment hidden from the client",
  });
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

export async function deleteAssessmentAction(formData: FormData): Promise<void> {
  const id = String(formData.get("reportId") ?? "").trim();
  if (!id) return;
  const jobId = await reportJobId(id);
  const { orgId } = await requireStaff(jobId);
  await prisma.diagnosisReport.deleteMany({ where: { id, orgId } });
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

/** Set the warranty coverage on the completed repair (shown in the portal). */
export async function setWarrantyAction(formData: FormData): Promise<void> {
  const jobId = String(formData.get("jobId") ?? "").trim();
  const months = Math.max(0, Math.floor(Number(String(formData.get("months") ?? "0"))));
  if (!jobId) return;
  const { user, orgId } = await requireStaff(jobId, "approve");

  const job = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { completedAt: true } });
  if (!job) return;

  if (months <= 0) {
    await prisma.job.updateMany({ where: { id: jobId, orgId }, data: { warrantyMonths: null, warrantyExpiresAt: null } });
  } else {
    const from = job.completedAt ?? new Date();
    const expires = new Date(from);
    expires.setMonth(expires.getMonth() + months);
    await prisma.job.updateMany({ where: { id: jobId, orgId }, data: { warrantyMonths: months, warrantyExpiresAt: expires } });
  }
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Job", entityId: jobId,
    action: "WARRANTY_SET", summary: months > 0 ? `Warranty set to ${months} months` : "Warranty cleared",
  });
  revalidatePath(`/jobs/${jobId}`);
}
