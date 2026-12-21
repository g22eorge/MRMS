import type { PaymentMethod } from "@prisma/client";

import type { Db, TxClient } from "@/lib/prisma";
import { postTechnicianPayout } from "@/lib/accounting/post";
import { resolveTechCost } from "@/lib/billing";

/**
 * Paying technicians, and the one writer of Job.externalPaid (ADR-006
 * decision 3).
 *
 * A technician is paid only by recording a payout: the TechnicianPayout
 * records are the proof, and the job is marked paid once they cover the
 * technician cost (the fee override, else the technician's bill). A job with
 * no cost set is never marked paid. Jobs flagged paid before this rule, with
 * no payout records, keep their flag as history until a payout is recorded on
 * them.
 *
 * It used to be written four ways: a manual checkbox field on the job form,
 * the job page payout, payout follow-ups "mark paid" (which set the flag even
 * when the payout insert failed, or when there was no cost and nothing paid),
 * and Payables bulk pay.
 *
 * Runs inside the caller's transaction, so the payout, its ledger posting and
 * the flag commit together.
 */

/**
 * Whether a job's technician cost is locked (owner 2026-12-08): once any
 * payout is recorded on it, or it is marked paid, the cost (fee and the
 * technician's bill) can no longer be edited, so what was paid stays measured
 * against the cost it was paid for.
 */
export async function techCostLocked(db: Db | TxClient, orgId: string, jobId: string): Promise<boolean> {
  const job = await db.job.findFirst({
    where: { id: jobId, orgId },
    select: { externalPaid: true, _count: { select: { technicianPayouts: true } } },
  });
  return Boolean(job && (job.externalPaid || job._count.technicianPayouts > 0));
}

export const TECH_COST_LOCKED_MESSAGE =
  "The technician has been paid on this job, so their cost can't change.";

export type RecordTechnicianPayoutResult =
  | { ok: true; payoutId: string; paidTotal: number; technicianCost: number; settled: boolean }
  | { ok: false; error: string };

export async function recordTechnicianPayout(
  tx: TxClient,
  input: {
    orgId: string;
    jobId: string;
    amount: number;
    method: PaymentMethod;
    actorUserId: string;
    reference?: string | null;
    note?: string | null;
    /** Ledger description; defaults to "Technician payout · <job number>". */
    description?: string;
  },
): Promise<RecordTechnicianPayoutResult> {
  const { orgId, jobId, amount, method, actorUserId } = input;
  if (!(amount > 0)) return { ok: false, error: "Enter a payout amount above zero" };

  await lockJob(tx, orgId, jobId);
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId },
    select: { id: true, jobNumber: true, externalTechFee: true, externalTechBill: true },
  });
  if (!job) return { ok: false, error: "Job not found" };

  const payout = await tx.technicianPayout.create({
    data: {
      orgId,
      jobId,
      amount,
      method,
      reference: input.reference ?? null,
      note: input.note ?? null,
      recordedById: actorUserId,
    },
    select: { id: true },
  });

  // Cash-basis ledger: cash leaves the till, so debit the expense and credit
  // cash. Idempotent on the payout id.
  // A trade business pays outside workers, not technicians: its books say so.
  const payoutOrg = await tx.organization.findUnique({ where: { id: orgId }, select: { tradeKey: true } });
  const ledgerLine = input.description ?? `Technician payout · ${job.jobNumber}`;
  await postTechnicianPayout(tx, {
    orgId,
    userId: actorUserId,
    amount,
    method,
    reference: `techpay:${payout.id}`,
    description: payoutOrg?.tradeKey && payoutOrg.tradeKey !== "repair" ? ledgerLine.replace(/^Technician payout/, "Outside work payout") : ledgerLine,
  });

  const technicianCost = resolveTechCost(job.externalTechFee, job.externalTechBill);
  const paidTotal = await paidSoFar(tx, orgId, jobId);
  const settled = technicianCost > 0 && paidTotal >= technicianCost;
  await setPaidFlag(tx, orgId, jobId, settled, actorUserId);

  return { ok: true, payoutId: payout.id, paidTotal, technicianCost, settled };
}

/**
 * Pay whatever is left of the technician cost and mark the technician paid
 * (payout follow-ups, Payables bulk pay). Records one payout for the
 * remainder; records nothing when the payouts already cover the cost. Refuses
 * when no cost is set: there is nothing to prove payment against.
 */
export async function payRemainingTechnicianCost(
  tx: TxClient,
  input: { orgId: string; jobId: string; method: PaymentMethod; actorUserId: string; note?: string; description?: string },
): Promise<{ ok: true; amount: number } | { ok: false; error: string }> {
  const { orgId, jobId, actorUserId } = input;
  // Locked before reading what has been paid: of two "mark paid" requests at
  // once, the second sees the first one's payout and pays nothing (issue #27).
  await lockJob(tx, orgId, jobId);
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId },
    select: { externalTechFee: true, externalTechBill: true },
  });
  if (!job) return { ok: false, error: "Job not found" };

  const cost = resolveTechCost(job.externalTechFee, job.externalTechBill);
  if (!(cost > 0)) return { ok: false, error: "No technician cost is set for this job. Set the cost first." };

  const remaining = Math.max(0, cost - (await paidSoFar(tx, orgId, jobId)));
  if (remaining > 0) {
    const recorded = await recordTechnicianPayout(tx, {
      orgId,
      jobId,
      amount: remaining,
      method: input.method,
      actorUserId,
      note: input.note ?? null,
      description: input.description,
    });
    if (!recorded.ok) return recorded;
  } else {
    await setPaidFlag(tx, orgId, jobId, true, actorUserId);
  }
  return { ok: true, amount: remaining };
}

async function lockJob(tx: TxClient, orgId: string, jobId: string) {
  await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${jobId} AND "orgId" = ${orgId} FOR UPDATE`;
}

async function paidSoFar(tx: TxClient, orgId: string, jobId: string): Promise<number> {
  const sum = await tx.technicianPayout.aggregate({ where: { orgId, jobId }, _sum: { amount: true } });
  return Number(sum._sum.amount ?? 0);
}

async function setPaidFlag(tx: TxClient, orgId: string, jobId: string, settled: boolean, actorUserId: string) {
  await tx.job.updateMany({
    where: { id: jobId, orgId },
    data: {
      externalPaid: settled,
      externalPaidAt: settled ? new Date() : null,
      externalPaidById: settled ? actorUserId : null,
    },
  });
}
