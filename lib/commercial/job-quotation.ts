import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { canGenerateQuotationForStatus } from "@/lib/documents";
import { prisma, type TxClient } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

/**
 * Issuing a repair job's quotation (issue #30): the number the customer will
 * hold, the date it was quoted, and the audit entry, written once and
 * together. The PDF renderer only reads what this stored, so viewing or
 * re-sending a quotation never changes it.
 */

export type IssueJobQuotationResult =
  | { ok: true; quotationNumber: string; quotedAt: Date; issuedNow: boolean }
  | { ok: false; error: string };

export async function issueJobQuotation(
  input: { orgId: string; jobId: string; actorUserId?: string | null },
  tx?: TxClient,
): Promise<IssueJobQuotationResult> {
  return tx ? issueIn(tx, input) : prisma.$transaction((t) => issueIn(t, input));
}

async function issueIn(
  tx: TxClient,
  { orgId, jobId, actorUserId }: { orgId: string; jobId: string; actorUserId?: string | null },
): Promise<IssueJobQuotationResult> {
  // Two sends of the same job wait for each other here, so the customer never
  // gets two numbers for one quote.
  await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${jobId} AND "orgId" = ${orgId} FOR UPDATE`;
  const job = await tx.job.findFirst({
    where: { id: jobId, orgId },
    select: { id: true, status: true, quotationNumber: true, quotedAt: true, clientBill: true, vatApplicable: true, quotedAmount: true, quotedVatApplicable: true },
  });
  if (!job) return { ok: false, error: "Job not found" };
  if (!canGenerateQuotationForStatus(job.status)) {
    return { ok: false, error: "Quotation can only be generated after diagnosis starts" };
  }

  // What the quotation says is stored with its number (finding 68), so a
  // re-send prints the same figures, and a bill that changed since goes out
  // under a new number rather than rewriting the one the client holds.
  const amount = job.clientBill ?? 0;
  const vat = job.vatApplicable;
  const stored = job.quotationNumber?.trim() || null;
  if (stored && job.quotedAt) {
    if (job.quotedAmount == null) {
      // Issued before the figures were stored: what it said is not known, so
      // today's figures are kept from now on under the same number.
      await tx.job.update({ where: { id: job.id }, data: { quotedAmount: amount, quotedVatApplicable: vat } });
      return { ok: true, quotationNumber: stored, quotedAt: job.quotedAt, issuedNow: false };
    }
    const unchanged = Math.abs(job.quotedAmount - amount) < 0.005 && (job.quotedVatApplicable ?? vat) === vat;
    if (unchanged) return { ok: true, quotationNumber: stored, quotedAt: job.quotedAt, issuedNow: false };
  }

  // A number that cannot be allocated fails the issue: printing a made-up one
  // would put a number on paper that the system does not know.
  const reissue = Boolean(stored && job.quotedAt);
  const quotationNumber = reissue ? await nextDocumentNumber(tx, "EST", "quotation", orgId) : stored ?? (await nextDocumentNumber(tx, "EST", "quotation", orgId));
  const quotedAt = reissue ? new Date() : job.quotedAt ?? new Date();
  await tx.job.update({ where: { id: job.id }, data: { quotationNumber, quotedAt, quotedAmount: amount, quotedVatApplicable: vat } });
  if ((reissue || !job.quotedAt) && actorUserId) {
    await jobHistoryWrite(tx, {
      jobId: job.id,
      userId: actorUserId,
      action: reissue ? "QUOTATION_REISSUED" : "QUOTATION_GENERATED",
      detail: JSON.stringify(reissue ? { quotationNumber, replaces: stored, was: job.quotedAmount, now: amount } : { quotationNumber }),
      orgId,
    });
  }
  return { ok: true, quotationNumber, quotedAt, issuedNow: true };
}
