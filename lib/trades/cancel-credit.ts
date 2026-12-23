/**
 * A trade business's job cancelled while its invoice still asks for money:
 * the invoice is credited in full, so nobody is asked to pay for work that is
 * not going ahead, and what the client already paid (a deposit) stays with
 * them as credit, to refund or use later. Nothing is refunded by itself.
 *
 * Repair is untouched: its cancelled jobs keep their invoices as they always
 * have. Best effort: a refusal is logged and the job stays closed.
 */
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { documentOwed, CREDIT_NOTE_AMOUNT_SELECT } from "@/lib/commercial/amount-owed";
import { issueCreditNote } from "@/lib/commercial/credit-notes";
import { jobHistoryWrite } from "@/lib/audit/record";

export const CANCEL_CREDIT_REASON = "Job cancelled. What the client paid stays with them as credit.";

/** Who may let a cancel credit an invoice: the roles that issue credit notes by hand. */
const CREDIT_ROLES = ["ADMIN", "OPS", "MANAGER", "OPERATIONS_MANAGER"];

export async function creditCancelledTradeJob(input: { orgId: string; jobId: string; actorUserId: string | null }): Promise<"CREDITED" | "NOTHING" | "REPAIR" | "NOT_ALLOWED" | "FAILED"> {
  const { orgId, jobId, actorUserId } = input;
  if (!actorUserId) return "NOTHING";
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { tradeKey: true, baseCurrency: true } });
  if (!org || org.tradeKey === "repair") return "REPAIR";
  // A technician may close a job, but only someone who issues credit notes
  // clears its bill. Otherwise the invoice stays for a manager to credit.
  const actor = await prisma.user.findFirst({ where: { id: actorUserId, orgId }, select: { role: true, permissionGrants: { select: { permission: true } } } });
  if (!actor || !CREDIT_ROLES.includes(actor.role)) return "NOT_ALLOWED";
  if (!can.undoSales({ role: actor.role, permissions: actor.permissionGrants.map((grant) => grant.permission) })) return "NOT_ALLOWED";
  const invoice = await prisma.invoice.findFirst({
    where: { orgId, jobId, status: "ISSUED" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      lines: { select: { id: true } },
    },
  });
  if (!invoice || invoice.lines.length === 0) return "NOTHING";
  const owed = documentOwed(invoice, org.baseCurrency).doc.owed;
  if (owed <= 0) return "NOTHING";
  try {
    const result = await prisma.$transaction((tx) =>
      issueCreditNote(tx, {
        orgId,
        userId: actorUserId,
        baseCurrency: org.baseCurrency,
        source: { kind: "invoice", id: invoice.id },
        reason: CANCEL_CREDIT_REASON,
        returns: invoice.lines.map((line) => ({ lineId: line.id, quantity: null })),
        writeOff: true,
      }),
    );
    if (result.status !== "ISSUED") {
      console.error("[trades] cancelled job credit refused", { jobId, status: result.status });
      return "FAILED";
    }
    await jobHistoryWrite(prisma, {
      orgId,
      jobId,
      userId: actorUserId,
      action: "JOB_CANCELLED_CREDITED",
      detail: JSON.stringify({ invoiceNumber: invoice.invoiceNumber, creditNoteNumber: result.creditNoteNumber, amount: result.totalAmount }),
    }).catch(() => {});
    return "CREDITED";
  } catch (error) {
    console.error("[trades] cancelled job credit failed", error);
    return "FAILED";
  }
}
