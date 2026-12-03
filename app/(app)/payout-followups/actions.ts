"use server";

import { redirect } from "next/navigation";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { revalidatePath } from "next/cache";

import { recordSupplierPayment, SupplierPaymentOverBalance } from "@/lib/commercial/supplier-payments";
import { resolveTechCost } from "@/lib/billing";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { createReceiptForPayment } from "@/lib/commercial/document-workflow";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { parsePaymentMethod } from "@/lib/constants/payment-methods";
import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { findRecentDuplicate } from "@/lib/dedup";
import { payRemainingTechnicianCost } from "@/lib/commercial/technician-payouts";
import { flash, flashError } from "@/lib/flash";

// ── Mark external tech payout as paid ───────────────────────────────────────

export async function markExternalTechPaid(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.reviewExternalBills({ role: user.role, permissions: user.permissions ?? [] }) && user.role !== "ADMIN") {
    redirect(flashError("/payout-followups", "You do not have permission to mark technician payouts."));
  }

  // assertOrgCanMutate check
  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) return;

  // Pays what is left of the technician cost and marks the technician paid
  // (lib/commercial/technician-payouts.ts, ADR-006). With no cost set there is
  // nothing to prove payment against, so it refuses rather than set the flag.
  const result = await prisma.$transaction(async (tx) => {
    const paid = await payRemainingTechnicianCost(tx, {
      orgId,
      jobId,
      method: "CASH",
      actorUserId: user.id,
      note: "Marked paid from finance payout follow-up",
      description: "Technician payout (finance follow-up)",
    });
    if (paid.ok) {
      await tx.auditLog.create({
        data: {
          orgId,
          jobId,
          userId: user.id,
          action: "EXTERNAL_TECH_PAYOUT_MARKED",
          detail: JSON.stringify({ markedAt: new Date().toISOString(), amount: paid.amount }),
        },
      });
    }
    return paid;
  });
  if (!result.ok) {
    redirect(flashError("/payout-followups", result.error));
  }

  revalidatePath("/payout-followups");
  revalidatePath("/payables");
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/technicians/payouts");
  revalidatePath("/dashboard");
}

// ── Receive client payment against an invoice ───────────────────────────────

export async function receiveInvoicePaymentAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  if (!(can.viewFinancials({ role: user.role, permissions: user.permissions ?? [] }) || ["ADMIN", "OPS"].includes(user.role))) {
    redirect(flashError("/payout-followups", "You do not have permission to receive payments."));
  }

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const invoiceId = String(formData.get("invoiceId") ?? "").trim();
  const amountRaw = Number(String(formData.get("amount") ?? "").trim());
  const methodRaw = String(formData.get("method") ?? "CASH").trim();
  const reference = String(formData.get("reference") ?? "").trim();

  if (!invoiceId) redirect(flashError("/payout-followups", "Pick an invoice first."));
  if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
    redirect(`/payout-followups?error=${encodeURIComponent("Enter a payment amount greater than zero.")}`);
  }
  const method = parsePaymentMethod(methodRaw, "OTHER");

  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, orgId },
    select: {
      id: true, totalAmount: true, paidAmount: true, jobId: true, clientId: true, status: true,
      currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
    },
  });
  if (!invoice) redirect(flashError("/payout-followups", "That invoice could not be found."));
  if (invoice.status === "VOID") redirect(flashError("/payout-followups", "That invoice is void and cannot take payments."));

  // The payment is in the invoice's own currency, at the invoice's rate.
  const baseCurrency = org.baseCurrency;
  const currency = normalizeCurrency(invoice.currency, baseCurrency);
  const exchangeRateToBase = currency === baseCurrency ? null : (invoice.exchangeRateToBase ?? null);
  if (currency !== baseCurrency && !(exchangeRateToBase && exchangeRateToBase > 0)) {
    redirect(flashError("/payout-followups", `This ${currency} invoice has no exchange rate. Record the payment from the invoice instead.`));
  }

  // After credit notes (lib/commercial/amount-owed).
  const left = documentOwed(invoice, baseCurrency).doc.owed;
  if (amountRaw > left) {
    redirect(`/payout-followups?error=${encodeURIComponent(`That is more than the outstanding balance of ${formatMoney(left, currency)}.`)}`);
  }

  // Payment + receipt + ledger post run inside the txn; ensure schema first.
  await prisma.$transaction(async (tx) => {
    // Inside the transaction, so the second of two racing requests sees the
    // first one's committed row rather than writing a second payment against
    // the same invoice.
    const dup = await findRecentDuplicate(tx.payment, {
      orgId, invoiceId: invoice.id, amount: amountRaw, method, createdById: user.id,
    });
    if (dup) return;

    const payment = await tx.payment.create({
      data: { invoiceId: invoice.id, currency, exchangeRateToBase, amount: amountRaw, method, reference: reference || null, createdById: user.id, orgId },
    });
    await createReceiptForPayment(tx, { orgId, paymentId: payment.id, invoiceId: invoice.id, clientId: invoice.clientId, amount: amountRaw, currency, issuedById: user.id, method });
    await syncInvoicePaymentState(tx, {
      orgId,
      invoiceId: invoice.id,
      baseCurrency,
      actorUserId: user.id,
      clientPaymentRef: reference || null,
    });
  });

  revalidatePath("/payout-followups");
  revalidatePath("/documents/invoices");
  redirect(flash("/payout-followups", "Invoice payment received"));
}

// ── Pay a supplier bill (bills tab + payables union) ────────────────────────
// Balance cap, dedupe, status, ledger and audit in one transaction. A hidden
// `section` field routes error banners back to the originating tab.

export async function paySupplierBillAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  if (!(can.approveInvoices(user) || can.runFinancialReports(user))) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  const sectionRaw = String(formData.get("section") ?? "bills").trim();
  const section = sectionRaw === "payables" ? "payables" : "bills";
  const back = `/payables?section=${section}`;
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  const billId = String(formData.get("billId") ?? "").trim();
  const amountRaw = Number(String(formData.get("amount") ?? "").trim());
  const methodRaw = String(formData.get("method") ?? "CASH").trim();
  const reference = String(formData.get("reference") ?? "").trim() || null;
  if (!billId) return;
  if (!Number.isFinite(amountRaw) || amountRaw <= 0) fail("Enter a payment amount greater than zero.");
  const method = parsePaymentMethod(methodRaw, "OTHER");

  const paid = await prisma
    .$transaction((tx) =>
      recordSupplierPayment(tx, {
        orgId, userId: user.id, billId, amount: amountRaw, baseCurrency: org.baseCurrency, method, reference, source: "payables",
      }),
    )
    .catch((err) => {
      if (err instanceof SupplierPaymentOverBalance) return { status: "OVER_BALANCE" as const, balance: 0, currency: "" };
      throw err;
    });

  if (paid.status === "OVER_BALANCE") {
    // No currency: another payment took the balance while this one was being saved.
    fail(paid.currency ? `That is more than the outstanding balance of ${formatMoney(paid.balance, paid.currency)}.` : "That is more than is still owed on this bill. Reload and check the balance.");
  }
  if (paid.status === "RECORDED") {
    await writeSystemAuditEvent({
      orgId,
      actorUserId: user.id,
      entityType: "SupplierBill",
      entityId: billId,
      action: "SUPPLIER_PAYMENT_RECORDED",
      summary: `Supplier payment on bill ${billId} (payables)`,
    });
  }

  revalidatePath("/payables");
  revalidatePath("/payout-followups");
  revalidatePath("/inventory/supplier-bills");
}

// ── Mark an expense paid (payables union) ────────────────────────────────────
// PaidAt guard in-txn, idempotent ledger post; lands back on Payables.

export async function payExpenseAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewFinancials(user)) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  const back = "/payables?section=payables";
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  const expenseId = String(formData.get("expenseId") ?? "").trim();
  if (!expenseId) return;
  const methodRaw = String(formData.get("method") ?? "").trim();
  const amountRaw = Number(String(formData.get("amount") ?? "").trim());
  const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
  const paidAt = paidAtRaw ? new Date(`${paidAtRaw}T12:00:00.000Z`) : new Date();
  if (Number.isNaN(paidAt.getTime())) fail("Enter a valid payment date.");

  await prisma.$transaction(async (tx) => {
    await recordExpensePayment(tx, {
      orgId,
      userId: user.id,
      expenseId,
      amount: amountRaw,
      method: methodRaw || null,
      paidAt,
    });
  }).catch((error: unknown) => {
    if (error instanceof Error && "digest" in error) throw error;
    fail(error instanceof Error ? error.message : "Could not record the payment.");
  });

  revalidatePath("/payables");
  revalidatePath("/payout-followups");
  revalidatePath("/finance/expenses");
}

// ── Pay a whole maturity bucket at once (Payables tab) ───────────────────────
// Recomputes the same union the tab shows (open bills, open expenses, tech
// dues), filters to the requested bucket, and settles every row: bills
// capped at balance, expenses and tech dues in full. Each row commits in its
// own transaction so one failure can't block the rest; the summary names
// what cleared and what needs a look. Capped per run for safety.
const BULK_BUCKETS = ["current", "d30", "d60", "d61"] as const;
const BULK_MAX_ROWS = 50;

export async function payBucketAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  if (!(can.approveInvoices(user) || can.runFinancialReports(user))) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  const bucketRaw = String(formData.get("bucket") ?? "").trim();
  const bucket = (BULK_BUCKETS as readonly string[]).includes(bucketRaw) ? bucketRaw : null;
  if (!bucket) redirect("/payables?error=" + encodeURIComponent("Pick a maturity bucket first."));
  const methodRaw = String(formData.get("method") ?? "CASH").trim();
  const method = parsePaymentMethod(methodRaw, "OTHER");
  const back = `/payables?section=payables&bucket=${bucket}`;
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  const DAY = 86_400_000;
  const now = Date.now();
  const ageOf = (d: Date | null | undefined) => (d ? Math.max(0, Math.floor((now - new Date(d).getTime()) / DAY)) : 0);
  const overdueOf = (d: Date | null | undefined) => {
    if (!d) return null;
    const diff = Math.floor((now - new Date(d).getTime()) / DAY);
    return diff > 0 ? diff : null;
  };
  const bucketOf = (age: number) => (age <= 0 ? "current" : age <= 30 ? "d30" : age <= 60 ? "d60" : "d61");

  const [bills, expenses, techJobs] = await Promise.all([
    prisma.supplierBill.findMany({
      where: { orgId, status: { in: ["POSTED", "PART_PAID"] } },
      orderBy: { dueAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, totalAmount: true, paidAmount: true, currency: true, dueAt: true },
    }),
    prisma.expense.findMany({
      where: { orgId, paidAt: null },
      orderBy: { createdAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, amount: true, paidAmount: true, dueAt: true, createdAt: true },
    }),
    prisma.job.findMany({
      where: { orgId, repairPath: "EXTERNAL", externalPaid: false, status: { in: ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"] } },
      orderBy: { updatedAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, jobNumber: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, updatedAt: true },
    }),
  ]);
  const techTotals = await getTechnicianPayoutTotalsByJobIds(techJobs.map((j) => j.id), orgId);

  type DueRow =
    | { kind: "BILL"; id: string; amount: number; age: number }
    | { kind: "EXPENSE"; id: string; amount: number; age: number }
    | { kind: "TECH"; id: string; amount: number; age: number };
  const due: DueRow[] = [
    ...bills.map((b): DueRow => {
      const overdue = overdueOf(b.dueAt);
      return {
        kind: "BILL", id: b.id,
        amount: Math.max(0, b.totalAmount - b.paidAmount),
        // Bills without a due date count as current, like the tab.
        age: overdue ?? 0,
      };
    }),
  ];
  for (const e of expenses) {
    const overdue = overdueOf(e.dueAt);
    due.push({
      kind: "EXPENSE", id: e.id,
      amount: Math.max(0, e.amount - e.paidAmount),
      age: overdue ?? ageOf(e.createdAt),
    });
  }
  for (const j of techJobs) {
    const paid = techTotals.get(j.id)?.paidAmount ?? 0;
    due.push({
      kind: "TECH", id: j.id,
      amount: Math.max(0, resolveTechCost(j.externalTechFee, j.externalTechBill) - paid),
      age: ageOf(j.deliveredAt ?? j.completedAt ?? j.updatedAt),
    });
  }
  const targets = due.filter((r) => r.amount > 0 && bucketOf(r.age) === bucket).slice(0, BULK_MAX_ROWS);
  if (targets.length === 0) fail("Nothing payable in that bucket right now.");

  let cleared = 0;
  const skipped: string[] = [];
  const today = new Date();
  for (const t of targets) {
    try {
      if (t.kind === "BILL") {
        // Pays what is still owed now, which may be less than when the page loaded.
        const bill = await prisma.supplierBill.findFirst({
          where: { id: t.id, orgId, status: { not: "CANCELLED" } },
          select: { totalAmount: true, paidAmount: true },
        });
        if (!bill) throw new Error("Bill gone.");
        const pay = Math.min(bill.totalAmount - bill.paidAmount, t.amount);
        if (!(pay > 0)) continue;
        const result = await prisma.$transaction((tx) =>
          recordSupplierPayment(tx, {
            orgId, userId: user.id, billId: t.id, amount: pay, baseCurrency: org.baseCurrency, method, source: "bulk",
          }),
        );
        if (result.status !== "RECORDED") throw new Error(`Bill not paid: ${result.status}`);
      } else if (t.kind === "EXPENSE") {
        await prisma.$transaction(async (tx) => {
          const { recordExpensePayment } = await import("@/lib/commercial/expense-payments");
          await recordExpensePayment(tx, {
            orgId, userId: user.id, expenseId: t.id, amount: t.amount, method, paidAt: today,
          });
        });
      } else {
        const job = await prisma.job.findFirst({
          where: { id: t.id, orgId },
          select: { id: true, jobNumber: true, externalTechFee: true, externalTechBill: true },
        });
        if (!job) throw new Error("Job gone.");
        const due = resolveTechCost(job.externalTechFee, job.externalTechBill);
        const paid = (await getTechnicianPayoutTotalsByJobIds([job.id], orgId)).get(job.id)?.paidAmount ?? 0;
        if (!(due - paid > 0)) continue;
        await prisma.$transaction(async (tx) => {
          const result = await payRemainingTechnicianCost(tx, {
            orgId,
            jobId: job.id,
            method: "CASH",
            actorUserId: user.id,
            note: "Bulk pay from Payables",
            description: `Technician payout ${job.jobNumber} (bulk)`,
          });
          if (!result.ok) throw new Error(result.error);
        });
      }
      cleared += 1;
    } catch (error) {
      if (error instanceof Error && "digest" in error) throw error;
      skipped.push(t.id);
    }
  }

  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "BulkPay",
    entityId: `${bucket}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    action: "BULK_PAY_BUCKET",
    summary: `Bulk-paid ${cleared} item(s) in ${bucket} bucket; skipped ${skipped.length}`,
  }).catch(() => {});

  revalidatePath("/payables");
  redirect(flash(back, cleared > 0
    ? `Paid ${cleared} item${cleared !== 1 ? "s" : ""}${skipped.length > 0 ? `, ${skipped.length} skipped` : ""}`
    : "Nothing cleared — rows changed while paying."));
}
