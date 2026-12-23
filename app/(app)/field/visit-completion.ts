import "server-only";

import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { nothingOwed } from "@/lib/jobs/quick-status";
import { prisma } from "@/lib/prisma";

import { updateJobAction } from "../jobs/[id]/actions";
import { jobHistoryWrite } from "@/lib/audit/record";
import { loadOrgTrade } from "@/lib/trades/org-trade";

/**
 * What finishing a collection or delivery visit means for its job.
 *
 * Collection: the job's history records who collected the device, from whom
 * and where, and a pickup request linked to the job is marked handed over.
 *
 * Delivery: a job waiting for pickup is moved on through the job page's own
 * status change (updateJobAction), so its rules, notifications, history and
 * invoicing apply as if someone had pressed the button there. With nothing
 * owed it completes; with money still owed it is marked delivered, which
 * records the handover and leaves the job open for payment. Either way the
 * history says who received the device.
 *
 * Best effort: the visit is already completed when this runs, and a failure
 * here is written to the job's history rather than undoing the visit.
 */
export async function applyVisitCompletion(params: {
  orgId: string;
  userId: string;
  staffName: string;
  visit: { id: string; type: string; jobId: string | null; address: string; contactName: string | null };
  signoffName?: string | null;
}): Promise<void> {
  const { orgId, userId, staffName, visit } = params;
  // The thing handed over, in the business's own word: a device for repair,
  // a sofa for a furniture shop (lib/trades).
  const orgTrade = await loadOrgTrade(orgId);
  const thing = orgTrade.stages ? orgTrade.template.words.item : "device";
  const Thing = thing.charAt(0).toUpperCase() + thing.slice(1);
  if (!visit.jobId) return;
  if (visit.type !== "COLLECTION" && visit.type !== "DELIVERY") return;

  const job = await prisma.job.findFirst({
    where: { id: visit.jobId, orgId },
    select: { id: true, status: true, clientBill: true, clientPaid: true, updatedAt: true },
  });
  if (!job) return;

  const signoff = params.signoffName?.trim() || null;

  if (visit.type === "COLLECTION") {
    await jobHistoryWrite(prisma, {
        orgId,
        jobId: job.id,
        userId,
        action: "DEVICE_COLLECTED",
        detail: JSON.stringify({
          note: `${Thing} collected by ${staffName}${signoff ? ` from ${signoff}` : ""}`,
          address: visit.address,
          visitId: visit.id,
        }),
      });
    await prisma.repairRequest.updateMany({
      where: { orgId, linkedJobId: job.id, handoverMethod: "REQUEST_PICKUP", handoverStatus: "PENDING" },
      data: { handoverStatus: "COMPLETED" },
    });
    return;
  }

  // DELIVERY
  let outcome = "Job status not changed: it was not waiting for pickup.";
  if (job.status === "READY_FOR_PICKUP") {
    const invoice = await prisma.invoice.findFirst({
      where: { orgId, jobId: job.id, status: { not: "VOID" } },
      select: {
        totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      },
    });
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
    const clientOwed = invoice ? documentOwed(invoice, org?.baseCurrency ?? "UGX").base.owed : null;
    const settled = nothingOwed({ status: job.status, clientBill: job.clientBill, clientPaid: job.clientPaid, clientOwed });
    const to = settled ? "COMPLETED" : "DELIVERED";

    const form = new FormData();
    form.set("jobId", job.id);
    form.set("nextStatus", to);
    form.set("deliveryMethod", "DELIVERY");
    if (signoff) form.set("deliveredTo", signoff);
    form.set("expectedUpdatedAt", job.updatedAt.toISOString());

    const result = await updateJobAction(form).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : "Could not update the job",
    }));
    outcome = result && "error" in result && result.error
      ? `Job status not changed: ${result.error}`
      : to === "COMPLETED"
        ? "Job completed."
        : "Job marked delivered; payment is still owed.";
  }

  await jobHistoryWrite(prisma, {
      orgId,
      jobId: job.id,
      userId,
      action: "DEVICE_DELIVERED",
      detail: JSON.stringify({
        note: `${Thing} delivered by ${staffName}${signoff ? `, received by ${signoff}` : ""}. ${outcome}`,
        address: visit.address,
        visitId: visit.id,
      }),
    });
}
