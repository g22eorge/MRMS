/**
 * Invoices a customer may see in the portal that are not tied to a repair:
 * raised straight to the client (a sale of parts, a service contract).
 * Repair invoices are reached through the repair, in the per-repair routes.
 *
 * One definition for the Documents page and the download route, so the page
 * never lists an invoice the route refuses, or the reverse.
 */
export function portalDirectInvoiceWhere(orgId: string, clientId: string) {
  return {
    orgId,
    clientId,
    jobId: null,
    // Drafts are internal and a voided invoice is no longer owed.
    status: { notIn: ["DRAFT", "VOID"] },
  } satisfies import("@prisma/client").Prisma.InvoiceWhereInput;
}
