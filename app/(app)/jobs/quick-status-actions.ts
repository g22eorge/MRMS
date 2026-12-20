"use server";

import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { quickMoveFor, quickStageMoveFor } from "@/lib/jobs/quick-status";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

import { updateJobAction } from "./[id]/actions";

export type QuickStatusResult = { ok: true; done: string } | { ok: false; error: string };

/**
 * The job list's one-click next step. It re-reads the job, checks the move is
 * still the one the row offered (someone may have changed the job since the
 * list loaded), and then hands over to updateJobAction, the job page's own
 * status change. Permissions, transition rules, the bill-before-completion
 * rule, notifications, status history, invoicing and stock all happen there.
 */
export async function quickStatusAction(jobId: string, fromStatus: string, toStatus: string, toStage?: string): Promise<QuickStatusResult> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, status: true, stageKey: true, clientBill: true, clientPaid: true, updatedAt: true },
  });
  if (!job) return { ok: false, error: "Job not found." };
  if (job.status !== fromStatus) {
    return { ok: false, error: "This job changed since the list loaded. Refresh and try again." };
  }

  let clientOwed: number | null = null;
  if (toStatus === "COMPLETED") {
    const invoice = await prisma.invoice.findFirst({
      where: { orgId, jobId, status: { not: "VOID" } },
      select: {
        totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      },
    });
    clientOwed = invoice ? documentOwed(invoice, org.baseCurrency).base.owed : null;
  }

  // A business with trade stages moves to the next stage (lib/trades).
  const { stages } = await loadOrgTrade(orgId);
  const facts = { status: job.status, stageKey: job.stageKey, clientBill: job.clientBill, clientPaid: job.clientPaid, clientOwed };
  const move = stages ? quickStageMoveFor(stages, facts, user) : quickMoveFor(facts, user);
  const moveStage = (move as { toStage?: string } | null)?.toStage;
  const stageMatches = !stages || moveStage === toStage;
  if (!move || move.to !== toStatus || !stageMatches) {
    return { ok: false, error: "That step isn't available for this job. Open the job to update it." };
  }

  const form = new FormData();
  form.set("jobId", job.id);
  if (moveStage) form.set("nextStage", moveStage);
  else form.set("nextStatus", move.to);
  form.set("expectedUpdatedAt", job.updatedAt.toISOString());
  if (move.to === "COMPLETED") form.set("deliveryMethod", "PICKUP");

  const result = await updateJobAction(form);
  if (result && "error" in result && result.error) return { ok: false, error: result.error };
  return { ok: true, done: move.done };
}
