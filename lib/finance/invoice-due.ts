import { prisma } from "@/lib/prisma";

/**
 * When an invoice is due: its own due date, or with none, the issue date plus
 * the business's "Days a client has to pay" (Settings > Notifications, 30 by
 * default). One rule for every page that says "overdue": the invoices list,
 * aged receivables, Ask Duukar, the dashboard, the morning email and
 * reminders (owner, 2026-12-17, design review AK2a).
 */
export const DEFAULT_PAYMENT_TERMS_DAYS = 30;
const DAY_MS = 86_400_000;

export function invoiceDueDate(doc: { dueDate?: Date | null; issuedAt: Date }, paymentTermsDays: number): Date {
  return doc.dueDate ?? new Date(doc.issuedAt.getTime() + paymentTermsDays * DAY_MS);
}

/** The business's days to pay, or 30 where it has never saved the setting. */
export async function paymentTermsDaysFor(orgId: string): Promise<number> {
  const row = await prisma.paymentReminderSettings
    .findUnique({ where: { orgId }, select: { paymentTermsDays: true } })
    .catch(() => null);
  return row?.paymentTermsDays && row.paymentTermsDays > 0 ? row.paymentTermsDays : DEFAULT_PAYMENT_TERMS_DAYS;
}
