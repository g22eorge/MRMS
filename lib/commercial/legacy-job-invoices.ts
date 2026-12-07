import type { PaymentMethod, Prisma } from "@prisma/client";

import { issueCreditNote } from "@/lib/commercial/credit-notes";
import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { issueJobInvoice } from "@/lib/commercial/job-invoice";
import type { Db, TxClient } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

/**
 * Jobs awaiting their invoice (issue #11, ADR-006). Before sending an invoice
 * issued it, the send path stamped an invoice number on the job and created
 * no Invoice, so these jobs are in no receivables list or statement. Nothing
 * in the data says whether the client paid, so each is resolved by a person:
 *
 * - PAID: the invoice is issued and a payment recorded in full on the date
 *   given, with its receipt and ledger entry.
 * - OWED: the invoice is issued unpaid. It joins receivables, statements and
 *   the payment reminders.
 * - WRITE_OFF: the invoice is issued and cancelled in full by a credit note,
 *   so nothing is owed and no money is recorded as received.
 *
 * No new job can get into this state: issueJobInvoice is the only writer of
 * a job's invoice number.
 *
 * Also listed: finished jobs with a bill that were never invoiced at all, no
 * number stamped (owner 2026-12-08: "the 27 finished, uninvoiced repairs are
 * invoiced"). Whether those clients paid is just as unknown, and payment
 * reminders would chase every one issued as owed, so they are resolved the
 * same way, one by one.
 */

const FINISHED = ["COMPLETED", "DELIVERED", "CLOSED"] as const;

/** A job with a bill, not paid, no invoice, and either a number stamped or finished. */
const AWAITING_INVOICE = {
  clientBill: { gt: 0 },
  clientPaid: false,
  invoice: { is: null },
  OR: [{ invoiceNumber: { not: null } }, { status: { in: [...FINISHED] } }],
} satisfies Prisma.JobWhereInput;

export type JobAwaitingInvoice = {
  id: string;
  jobNumber: string;
  /** Empty when no number was ever stamped: one is drawn when it is resolved. */
  invoiceNumber: string;
  status: string;
  completedAt: Date | null;
  clientBill: number;
  clientName: string | null;
};

export async function listJobsAwaitingInvoice(db: Db | TxClient, orgId: string): Promise<JobAwaitingInvoice[]> {
  const jobs = await db.job.findMany({
    where: { orgId, ...AWAITING_INVOICE },
    orderBy: [{ completedAt: "asc" }, { receivedAt: "asc" }],
    select: { id: true, jobNumber: true, invoiceNumber: true, status: true, completedAt: true, clientBill: true, client: { select: { fullName: true } } },
  });
  return jobs.map((job) => ({
    id: job.id,
    jobNumber: job.jobNumber,
    invoiceNumber: job.invoiceNumber ?? "",
    status: String(job.status),
    completedAt: job.completedAt,
    clientBill: job.clientBill ?? 0,
    clientName: job.client?.fullName ?? null,
  }));
}

export type JobInvoiceDecision = "PAID" | "OWED" | "WRITE_OFF";

export type ResolveJobAwaitingInvoiceResult =
  | { status: "RESOLVED"; decision: JobInvoiceDecision; invoiceNumber: string }
  /** Not in this organisation, or no longer awaiting an invoice. */
  | { status: "NOT_FOUND" };

/** Thrown when a step refuses, so the caller's transaction rolls back whole. */
export class JobInvoiceResolutionFailed extends Error {}

export async function resolveJobAwaitingInvoice(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    baseCurrency: string;
    jobId: string;
    decision: JobInvoiceDecision;
    /** PAID: when the client paid. Defaults to the day the job was completed. */
    paidOn?: Date | null;
    /** PAID: how. */
    method?: PaymentMethod;
  },
): Promise<ResolveJobAwaitingInvoiceResult> {
  const { orgId, userId, baseCurrency, jobId, decision } = input;

  // Two people marking the same job wait here; the second finds it resolved.
  await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${jobId} AND "orgId" = ${orgId} FOR UPDATE`;
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId, ...AWAITING_INVOICE },
    select: { id: true, jobNumber: true, clientBill: true, completedAt: true },
  });
  if (!job) return { status: "NOT_FOUND" };

  const issued = await issueJobInvoice({ orgId, jobId, actorUserId: userId }, tx);
  if (!issued.ok) throw new JobInvoiceResolutionFailed(issued.error);

  if (decision === "PAID") {
    const invoice = await tx.invoice.findFirst({ where: { id: issued.invoiceId, orgId }, select: { totalAmount: true } });
    const paid = await recordInvoicePayment(tx, {
      orgId,
      userId,
      baseCurrency,
      invoiceId: issued.invoiceId,
      amount: invoice?.totalAmount ?? 0,
      method: input.method ?? "CASH",
      receivedAt: input.paidOn ?? job.completedAt ?? new Date(),
      note: "Recorded after the fact: this job's invoice was sent before sending issued one (issue #11).",
    });
    if (paid.status !== "RECORDED") throw new JobInvoiceResolutionFailed(`The payment was not recorded (${paid.status}).`);
  }

  if (decision === "WRITE_OFF") {
    const lines = await tx.invoiceLine.findMany({ where: { invoiceId: issued.invoiceId, orgId }, select: { id: true } });
    const credited = await issueCreditNote(tx, {
      orgId,
      userId,
      baseCurrency,
      source: { kind: "invoice", id: issued.invoiceId },
      reason: "Written off",
      returns: lines.map((line) => ({ lineId: line.id, quantity: null })),
      writeOff: true,
    });
    if (credited.status !== "ISSUED") throw new JobInvoiceResolutionFailed(`The write-off was not recorded (${credited.status}).`);
    const after = await tx.invoice.findFirst({ where: { id: issued.invoiceId, orgId }, select: { status: true } });
    if (after?.status !== "PAID") throw new JobInvoiceResolutionFailed("The credit note did not cover the whole invoice.");
  }

  await jobHistoryWrite(tx, {
      orgId,
      jobId,
      userId,
      action: "JOB_INVOICE_RESOLVED",
      detail: JSON.stringify({ decision, invoiceNumber: issued.invoiceNumber, paidOn: decision === "PAID" ? (input.paidOn ?? job.completedAt ?? null) : null, method: decision === "PAID" ? (input.method ?? "CASH") : null }),
    });
  return { status: "RESOLVED", decision, invoiceNumber: issued.invoiceNumber };
}
