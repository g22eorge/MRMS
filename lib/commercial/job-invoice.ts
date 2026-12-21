import { prisma, type TxClient } from "@/lib/prisma";
import { branchForNewRecord } from "@/lib/branches/scope";
import { createReceiptForPayment, nextAvailableInvoiceNumber } from "@/lib/commercial/document-workflow";
import { syncJobInvoiceLines } from "@/lib/commercial/job-invoice-lines";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { normalizeCurrency } from "@/lib/currency";
import { canGenerateInvoiceForStatus } from "@/lib/documents";
import { jobHistoryWrite } from "@/lib/audit/record";
import { releaseVoidedInvoice } from "@/lib/commercial/invoice-stock";
import type { Db } from "@/lib/prisma";

export type IssueJobInvoiceResult =
  | { ok: true; invoiceId: string; invoiceNumber: string; created: boolean }
  | { ok: false; error: string };

/**
 * Issue a repair job's invoice: the one place a job's Invoice is created or
 * brought up to date (issue #12).
 *
 * Creates the Invoice the first time, under the number already stamped on the
 * job when there is one (otherwise the next number from the org's sequence),
 * and updates it after that: the total follows the job's bill, the lines are
 * rebuilt from the job, and paid/issued status is recomputed from payments
 * and credit notes. The number and issue date never change once issued. The
 * job is stamped with the invoice number.
 *
 * It used to live in two places: the PDF renderer (download, completion) and
 * the client-payment action, which had drifted apart; and sending an invoice
 * stamped a number on the job without creating an Invoice at all, so it never
 * reached receivables or the client's statement.
 *
 * No job-status rule here: a deposit can be recorded at any stage. Callers
 * that produce a document check canGenerateInvoiceForStatus first.
 *
 * Once issued, an invoice is not rewritten (owner 2026-12-08, "lock once
 * invoiced"): while its total already matches the bill and it has lines,
 * downloading, sending or taking a payment leaves its total and lines alone.
 * The bill itself is locked from then on (jobBillLock); a change goes through
 * a credit note, or voiding the invoice and invoicing again. Before the job is
 * ready, a deposit invoice still follows the bill. A voided invoice is not the
 * job's invoice: a new one is issued under a new number.
 *
 * Runs in its own transaction, or in `tx` when the caller is already in one.
 */
export async function issueJobInvoice(
  input: { orgId: string; jobId: string; actorUserId?: string | null },
  tx?: TxClient,
): Promise<IssueJobInvoiceResult> {
  return tx ? issueIn(tx, input) : prisma.$transaction((t) => issueIn(t, input));
}

async function issueIn(
  tx: TxClient,
  { orgId, jobId, actorUserId }: { orgId: string; jobId: string; actorUserId?: string | null },
): Promise<IssueJobInvoiceResult> {
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId },
    select: {
      id: true,
      clientId: true,
      clientBill: true,
      invoiceNumber: true,
      invoiceIssuedAt: true,
      branchId: true,
      // Everything the invoice lines are composed from.
      brand: true,
      model: true,
      deviceType: true,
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
  if (!job) return { ok: false, error: "Job not found" };

  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  const currency = normalizeCurrency(org?.baseCurrency, "UGX");
  const totalAmount = typeof job.clientBill === "number" ? job.clientBill : 0;

  const found = await tx.invoice.findFirst({
    where: { orgId, jobId },
    select: { id: true, invoiceNumber: true, issuedAt: true, status: true, totalAmount: true, _count: { select: { lines: true } } },
  });
  // An invoice voided before voiding released its job is set aside here.
  if (found?.status === "VOID") await releaseVoidedInvoice(tx, { orgId, invoiceId: found.id, userId: actorUserId });
  const existing = found?.status === "VOID" ? null : found;
  const stampedNumber = found?.status === "VOID" && job.invoiceNumber === found.invoiceNumber ? null : job.invoiceNumber;

  // Already issued for this bill: leave the document as it is.
  if (existing && existing._count.lines > 0 && Math.abs(existing.totalAmount - totalAmount) < 0.005) {
    await syncInvoicePaymentState(tx, { orgId, invoiceId: existing.id, baseCurrency: currency, actorUserId: actorUserId ?? null });
    if (job.invoiceNumber !== existing.invoiceNumber || !job.invoiceIssuedAt) {
      await tx.job.updateMany({ where: { id: jobId, orgId }, data: { invoiceNumber: existing.invoiceNumber, invoiceIssuedAt: existing.issuedAt } });
    }
    return { ok: true, invoiceId: existing.id, invoiceNumber: existing.invoiceNumber, created: false };
  }
  const invoiceNumber = await nextAvailableInvoiceNumber(
    tx,
    orgId,
    existing?.invoiceNumber ?? stampedNumber?.trim() ?? null,
    existing?.id,
  );
  const issuedAt = existing?.issuedAt ?? (stampedNumber ? job.invoiceIssuedAt : null) ?? new Date();

  // clientId comes from the job: the client statement and every receivables
  // view query invoices by clientId, so an invoice without it is invisible on
  // the client's account no matter what it is worth.
  const invoice = existing
    ? await tx.invoice.update({
        where: { id: existing.id },
        data: {
          invoiceNumber,
          totalAmount,
          currency,
          ...(job.clientId ? { clientId: job.clientId } : {}),
        },
        select: { id: true },
      })
    : await tx.invoice.create({
        data: {
          orgId,
          // The job's branch (ADR-012).
          branchId: await branchForNewRecord(tx, orgId, null, job.branchId),
          jobId,
          clientId: job.clientId,
          createdById: actorUserId ?? null,
          invoiceNumber,
          issuedAt,
          currency,
          totalAmount,
          paidAmount: 0,
          status: "ISSUED",
        },
        select: { id: true },
      });

  // Itemise the repair so the invoice can be credited line by line and the
  // PDF's subtotal is accounted for. Rebuilt each time because the bill can
  // change before the job closes; the lines always sum to the total.
  await syncJobInvoiceLines(tx, { orgId, invoiceId: invoice.id, job, clientBill: totalAmount, currency });

  // A new total must not strand a covered invoice as ISSUED, nor a zero bill
  // as owed: recompute from payments and credit notes.
  await syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency: currency, actorUserId: actorUserId ?? null });

  if (job.invoiceNumber !== invoiceNumber || !job.invoiceIssuedAt || job.invoiceIssuedAt.getTime() !== issuedAt.getTime()) {
    await tx.job.updateMany({ where: { id: jobId, orgId }, data: { invoiceNumber, invoiceIssuedAt: issuedAt } });
  }

  if (!existing && actorUserId) {
    await jobHistoryWrite(tx, { orgId, jobId, userId: actorUserId, action: "INVOICE_GENERATED", detail: JSON.stringify({ invoiceNumber }) });
  }

  return { ok: true, invoiceId: invoice.id, invoiceNumber, created: !existing };
}

/**
 * Whether a job's bill is locked (owner 2026-12-08): the job is ready for
 * pickup or finished and has an invoice that is not void, paid or not. Then
 * the bill and its VAT cannot change; a change goes through a credit note, or
 * voiding the invoice and invoicing again. Returns the invoice number, or null
 * when the bill may change (a deposit invoice before the job is ready follows
 * the bill).
 */
export async function jobBillLock(db: Db | TxClient, orgId: string, jobId: string): Promise<string | null> {
  const job = await db.job.findFirst({
    where: { id: jobId, orgId },
    select: { status: true, invoice: { select: { invoiceNumber: true, status: true } } },
  });
  if (!job?.invoice || job.invoice.status === "VOID") return null;
  return canGenerateInvoiceForStatus(job.status) ? job.invoice.invoiceNumber : null;
}

export const BILL_LOCKED_MESSAGE = (invoiceNumber: string) =>
  `Invoice ${invoiceNumber} has been issued, so the bill can't change. Issue a credit note, or void the invoice and invoice again.`;

/** Refusal for an invoice document before the job is ready, in words every trade reads. */
export const INVOICE_NOT_READY = "Invoice can only be generated once the job is ready";

/**
 * Issue the invoice for a PDF that is going to the customer (download, send,
 * the "Issue invoice" button). Same as issueJobInvoice, but refuses before the
 * repair reaches pickup: an invoice document is not issued for work still in
 * progress. A deposit recorded earlier issues through issueJobInvoice.
 */
export async function issueJobInvoiceForDocument(input: {
  orgId: string;
  jobId: string;
  actorUserId?: string | null;
}): Promise<IssueJobInvoiceResult> {
  const job = await prisma.job.findFirst({ where: { id: input.jobId, orgId: input.orgId }, select: { status: true } });
  if (!job) return { ok: false, error: "Job not found" };
  if (!canGenerateInvoiceForStatus(job.status)) {
    return { ok: false, error: INVOICE_NOT_READY };
  }
  return issueJobInvoice(input);
}

/**
 * Bring an old no-charge job in line with ADR-006: a finished job with nothing
 * to charge gets a PAID zero invoice, as new no-charge jobs now do, and the
 * payment sync then reads it client-paid. Records a missing bill as zero.
 * Idempotent. Run by data-heal (issue #11, slice 4).
 */
export async function invoiceNoChargeJob(
  tx: TxClient,
  input: { orgId: string; jobId: string; actorUserId?: string | null },
): Promise<IssueJobInvoiceResult> {
  const job = await tx.job.findFirst({ where: { id: input.jobId, orgId: input.orgId }, select: { clientBill: true } });
  if (!job) return { ok: false, error: "Job not found" };
  if (typeof job.clientBill === "number" && job.clientBill !== 0) return { ok: false, error: "Job has a bill" };
  if (job.clientBill === null) {
    await tx.job.updateMany({ where: { id: input.jobId, orgId: input.orgId }, data: { clientBill: 0 } });
  }
  return issueJobInvoice(input, tx);
}

/**
 * Record properly an old job marked client-paid by hand, before ADR-006
 * removed that flag: issue its invoice (under the number already on the job)
 * and record the payment for the bill on the date it was marked paid, with
 * its receipt and ledger posting on that date. The owner chose this over
 * leaving the flag as history (issue #11, slice 4).
 *
 * The method was never recorded, so the payment says OTHER. The journal
 * author is whoever marked the job paid, else whoever created the job.
 * Idempotent: a job whose invoice already has a payment is left alone.
 */
export async function recordLegacyClientPayment(
  tx: TxClient,
  input: { orgId: string; jobId: string },
): Promise<IssueJobInvoiceResult> {
  const { orgId, jobId } = input;
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId },
    select: { clientBill: true, clientPaid: true, clientPaidAt: true, clientPaidById: true, completedAt: true, createdById: true, clientId: true, clientPaymentRef: true },
  });
  if (!job) return { ok: false, error: "Job not found" };
  const bill = typeof job.clientBill === "number" ? job.clientBill : 0;
  if (!job.clientPaid || !(bill > 0)) return { ok: false, error: "Job is not a paid job with a bill" };

  const author = job.clientPaidById ?? job.createdById ?? null;
  const issued = await issueJobInvoice({ orgId, jobId, actorUserId: author }, tx);
  if (!issued.ok) return issued;
  if ((await tx.payment.count({ where: { orgId, invoiceId: issued.invoiceId } })) > 0) return issued;

  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  const currency = normalizeCurrency(org?.baseCurrency, "UGX");
  const paidOn = job.clientPaidAt ?? job.completedAt ?? new Date();
  // The payment goes on its invoice's branch (ADR-012).
  const paidInvoice = await tx.invoice.findFirst({ where: { id: issued.invoiceId, orgId }, select: { branchId: true } });
  const branchId = await branchForNewRecord(tx, orgId, null, paidInvoice?.branchId);
  const payment = await tx.payment.create({
    data: {
      orgId,
      branchId,
      invoiceId: issued.invoiceId,
      amount: bill,
      currency,
      method: "OTHER",
      kind: "PAYMENT",
      reference: job.clientPaymentRef ?? null,
      note: "Recorded after the fact: this job was marked paid by hand before payments were required (issue #11).",
      receivedAt: paidOn,
      createdById: author,
    },
    select: { id: true },
  });
  await createReceiptForPayment(tx, {
    orgId,
    paymentId: payment.id,
    invoiceId: issued.invoiceId,
    clientId: job.clientId ?? null,
    amount: bill,
    currency,
    issuedById: author,
    method: "OTHER",
    date: paidOn,
  });
  await syncInvoicePaymentState(tx, { orgId, invoiceId: issued.invoiceId, baseCurrency: currency, actorUserId: author });
  return issued;
}
