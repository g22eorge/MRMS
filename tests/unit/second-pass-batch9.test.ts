/**
 * Second review, batch 9 (2026-12-08): the rules each finding asked for,
 * checked where they live. The stock and void rules have their own tests in
 * stock-moves.test.ts and invoice-stock.test.ts.
 */
import { readFileSync, existsSync } from "fs";
import { expect, test } from "bun:test";
import { JobStatus } from "@prisma/client";

import { OUTSOURCING_STATUSES } from "@/lib/notifications/client-messages";

const src = (f: string) => readFileSync(f, "utf8");

test("finding 74: no client message while a repair is outsourced", () => {
  expect([...OUTSOURCING_STATUSES].sort()).toEqual(
    ["ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR", "PENDING_EXTERNAL_ASSIGNMENT", "REFERRED", "RETURNED_FROM_EXTERNAL"],
  );
  expect(OUTSOURCING_STATUSES.has(JobStatus.IN_REPAIR)).toBe(false);
  const s = src("lib/notifications/index.ts");
  // Staff still hear; the client part stops.
  expect(s.indexOf("OUTSOURCING_STATUSES.has(newStatus)")).toBeGreaterThan(s.indexOf("alertStaff(orgId, { type: NotificationType.STATUS_CHANGE"));
  expect(s.indexOf("OUTSOURCING_STATUSES.has(newStatus)")).toBeLessThan(s.indexOf("clientStatusWhatsAppEnabled(orgId)"));
});

test("finding 70: delivered jobs get the rating link, and an empty template field is sent as a dash", () => {
  const s = src("lib/notifications/client-messages.ts");
  expect(s).toContain("new Set([JobStatus.DELIVERED, JobStatus.COMPLETED, JobStatus.CLOSED])");
  expect(s).toContain("status === JobStatus.COMPLETED || status === JobStatus.DELIVERED) return OutboundMessageType.JOB_COMPLETED");
  expect(src("lib/notifications/templates.ts")).toContain('return text === "" ? "-" : text;');
  expect(existsSync("docs/whatsapp-link-templates.md")).toBe(true);
});

test("finding 49: a return comes off cost when the goods come back", () => {
  expect(src("lib/finance/period-figures.ts")).toContain("itemsReceivedBackAt");
});

test("finding 65: the portal opens the issued invoice itself", () => {
  const s = src("app/api/portal/invoice/[jobId]/route.ts");
  expect(s).toContain("renderInvoicePdf(session.org.id, job.invoice.id)");
  expect(s).not.toContain("generateInvoiceBuffer");
});

test("finding 67: manual reminders are invoice reminders on the invoice, once a day", () => {
  const s = src("lib/commercial/invoice-reminders.ts");
  expect(s.match(/invoiceId: invoice\.id,\n\s+to: recipient/g)?.length).toBe(2);
  expect(s).not.toContain("OutboundMessageType.JOB_STATUS_UPDATE");
  expect(s).toContain("Already reminded today");
  expect(src("lib/notifications/payment-reminders.ts")).toContain("documentOwed(invoice, org.baseCurrency).base.owed > settings.manualReviewAbove");
});

test("finding 89: no unguarded helpers exported from server action files", () => {
  expect(src("app/(app)/jobs/new/actions.ts")).not.toContain("export async function generateJobNumber");
  expect(src("app/(app)/inventory/actions.ts")).not.toContain("generatePartSku(orgId: string)");
  expect(src("app/(app)/sales/actions.ts")).not.toContain("export async function createQuotation(");
});

test("findings 71, 78: deleting or moving a job cancels its queued messages; a job with payouts is not deleted", () => {
  const del = src("app/(app)/jobs/page.tsx");
  expect(del).toContain("cancelPendingJobMessages(");
  expect(del).toContain("prisma.technicianPayout.count(");
  expect(del).toContain('status: "RESERVED"');
  expect(src("app/(app)/jobs/[id]/move-actions.ts")).toContain("cancelPendingJobMessages(");
});

test("finding 75: a status change only lands on the status it was read from", () => {
  expect(src("lib/jobs/transition.ts")).toMatch(/updateMany\(\{[\s\S]{0,200}status: /);
  expect(src("app/(app)/jobs/[id]/actions.ts")).toContain("status: existing.status");
});

test("finding 79: the scheduler catches up daily jobs missed in a restart, and retries respect module switches", () => {
  expect(src("scripts/scheduler.mjs")).toContain("catchUp()");
  expect(src("lib/notifications/whatsapp-outbox.ts")).toContain('{ OR: [{ jobId: null }, { org: orgsWithModule("JOBS") }] }');
});

test("finding 63: follow-ups skip expired quotations", () => {
  expect(src("lib/commercial/quote-followups.ts")).toContain("stillValid(");
});
