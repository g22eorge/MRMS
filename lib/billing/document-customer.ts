import { PLAN_LIMITS, PLAN_LABELS, getOrgPlan } from "@/lib/plan-limits";
import { prisma } from "@/lib/prisma";

/**
 * On a plan with a monthly number of documents, the customer on a quotation or
 * invoice is fixed once it has been sent or paid. Otherwise one document could
 * be renamed and sent to customer after customer, and the limit would mean
 * nothing. Plans without that limit are not affected.
 */
async function documentsAreCounted(orgId: string): Promise<string | null> {
  const plan = await getOrgPlan(orgId);
  return PLAN_LIMITS[plan].maxDocumentsPerMonth === Infinity ? null : PLAN_LABELS[plan];
}

/** Null when the customer may still be changed; otherwise the words to show. */
export async function invoiceCustomerFixed(orgId: string, invoiceId: string): Promise<string | null> {
  const plan = await documentsAreCounted(orgId);
  if (!plan) return null;
  const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, orgId }, select: { paidAmount: true, status: true, jobId: true } });
  if (!invoice) return null;
  const fixed =
    invoice.paidAmount > 0 ||
    invoice.status === "PAID" ||
    (await prisma.systemAuditEvent.count({ where: { orgId, entityType: "Invoice", entityId: invoiceId, action: "INVOICE_SENT" } })) > 0 ||
    // Sent from the job page: recorded in the job's history.
    (invoice.jobId !== null &&
      (await prisma.auditLog.count({ where: { orgId, jobId: invoice.jobId, action: { in: ["INVOICE_SENT_WHATSAPP", "INVOICE_SENT_EMAIL"] } } })) > 0) ||
    // From a quotation: converting is accepting, so the customer is agreed.
    // Otherwise voiding and converting again would give one for each customer.
    (await prisma.quotation.count({ where: { orgId, convertedToInvoiceId: invoiceId } })) > 0;
  return fixed ? `On the ${plan} plan the customer on this invoice can no longer be changed.` : null;
}

export async function quotationCustomerFixed(orgId: string, quotation: { status: string }): Promise<string | null> {
  if (quotation.status === "DRAFT") return null;
  const plan = await documentsAreCounted(orgId);
  return plan ? `On the ${plan} plan the customer on this quotation can no longer be changed.` : null;
}
