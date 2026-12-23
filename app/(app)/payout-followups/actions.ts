"use server";

import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { recordSupplierPayment, SupplierPaymentOverBalance } from "@/lib/commercial/supplier-payments";
import { resolveTechCost } from "@/lib/billing";
import { formatMoney } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchLimit, branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { BULK_BUCKETS, bulkPayBranch, bulkPayTargets, type BulkBucket } from "@/lib/payables/bulk-pay";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { parsePaymentMethod } from "@/lib/constants/payment-methods";
import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { overBalanceMessage } from "@/lib/commercial/payment-refusals";
import { payRemainingTechnicianCost } from "@/lib/commercial/technician-payouts";
import { flash, flashError } from "@/lib/flash";
import { jobHistoryWrite } from "@/lib/audit/record";
import { expenseScope } from "@/lib/finance/expense-scope";

// ── Mark external tech payout as paid ───────────────────────────────────────

export async function markExternalTechPaid(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!can.reviewExternalBills({ role: user.role, permissions: user.permissions ?? [] }) && user.role !== "ADMIN") {
    redirect(flashError("/payout-followups", "You do not have permission to mark technician payouts."));
  }

  // assertOrgCanMutate check
  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) return;
  // A repair of another branch is treated as not there (ADR-012).
  const ownJob = await prisma.job.findFirst({ where: { id: jobId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!ownJob) redirect(flashError("/payout-followups", "Job not found"));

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
      await jobHistoryWrite(tx, {
          orgId,
          jobId,
          userId: user.id,
          action: "EXTERNAL_TECH_PAYOUT_MARKED",
          detail: JSON.stringify({ markedAt: new Date().toISOString(), amount: paid.amount }),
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
  await assertModule(orgId, "JOBS");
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

  // An invoice of another branch is treated as not there (ADR-012).
  const ownInvoice = await prisma.invoice.findFirst({ where: { id: invoiceId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!ownInvoice) redirect(flashError("/payout-followups", "That invoice could not be found, or it is void."));

  // The payment is in the invoice's own currency, at the invoice's rate.
  // Lock, balance check, duplicate check, receipt and paid state:
  // lib/commercial/invoice-payments.ts.
  const result = await prisma.$transaction((tx) =>
    recordInvoicePayment(tx, {
      orgId,
      userId: user.id,
      baseCurrency: org.baseCurrency,
      invoiceId,
      amount: amountRaw,
      method,
      reference,
      clientPaymentRef: reference || null,
    }),
  );
  if (result.status === "NOT_FOUND") redirect(flashError("/payout-followups", "That invoice could not be found, or it is void."));
  if (result.status === "RATE_REQUIRED") {
    redirect(flashError("/payout-followups", `This ${result.currency} invoice has no exchange rate. Record the payment from the invoice instead.`));
  }
  if (result.status === "OVER_BALANCE") {
    redirect(`/payout-followups?error=${encodeURIComponent(overBalanceMessage(result))}`);
  }

  revalidatePath("/payout-followups");
  revalidatePath("/documents/invoices");
  redirect(flash("/payout-followups", "Invoice payment received"));
}

// ── Pay a supplier bill (bills tab + payables union) ────────────────────────
// Balance cap, dedupe, status, ledger and audit in one transaction. A hidden
// `section` field routes error banners back to the originating tab.

export async function paySupplierBillAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!can.viewCosts(user) || !(can.approveInvoices(user) || can.runFinancialReports(user))) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  const sectionRaw = String(formData.get("section") ?? "bills").trim();
  const section = sectionRaw === "payables" ? "payables" : "bills";
  const back = withBranchParam(`/payables?section=${section}`, formData);
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  const billId = String(formData.get("billId") ?? "").trim();
  const amountRaw = Number(String(formData.get("amount") ?? "").trim());
  const methodRaw = String(formData.get("method") ?? "CASH").trim();
  const reference = String(formData.get("reference") ?? "").trim() || null;
  if (!billId) return;
  if (!Number.isFinite(amountRaw) || amountRaw <= 0) fail("Enter a payment amount greater than zero.");
  const method = parsePaymentMethod(methodRaw, "OTHER");

  // A bill of another branch is treated as not there (ADR-012), as the
  // recorder treats a missing bill: nothing is paid.
  const ownBill = await prisma.supplierBill.findFirst({ where: { id: billId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!ownBill) return;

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
  await assertModule(orgId, "JOBS");
  // Paid only by those the Expenses page lets in (owner, 2026-12-23).
  if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  const back = withBranchParam("/payables?section=payables", formData);
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  const expenseId = String(formData.get("expenseId") ?? "").trim();
  if (!expenseId) return;
  const methodRaw = String(formData.get("method") ?? "").trim();
  const amountRaw = Number(String(formData.get("amount") ?? "").trim());
  const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
  const paidAt = paidAtRaw ? new Date(`${paidAtRaw}T12:00:00.000Z`) : new Date();
  if (Number.isNaN(paidAt.getTime())) fail("Enter a valid payment date.");

  await prisma.$transaction(async (tx) => {
    // An expense of another branch is treated as not there (ADR-012).
    const own = await tx.expense.findFirst({ where: { id: expenseId, orgId, ...branchWhere(user), ...expenseScope(user) }, select: { id: true } });
    if (!own) throw new Error("Expense not found.");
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
// dues) on the branch the tab shows (lib/payables/bulk-pay.ts), filters to the
// requested bucket, and settles every row: bills capped at balance, expenses
// and tech dues in full. Each row commits in its own transaction so one
// failure can't block the rest; the summary names what cleared and what needs
// a look. Capped per run for safety.
export async function payBucketAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!can.viewCosts(user) || !(can.approveInvoices(user) || can.runFinancialReports(user))) redirect("/dashboard");

  const { assertOrgCanMutate } = await import("@/lib/org-write");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });

  // The branch the page counted: a limited person's own whatever was sent,
  // else the picked one if it is this business's, else every branch.
  const branch = await bulkPayBranch(orgId, user, String(formData.get("branch") ?? ""));
  const keepBranch = branch.branchId && !branchLimit(user) ? `&branch=${encodeURIComponent(branch.branchId)}` : "";

  const bucketRaw = String(formData.get("bucket") ?? "").trim();
  const bucket = (BULK_BUCKETS as readonly string[]).includes(bucketRaw) ? (bucketRaw as BulkBucket) : null;
  if (!bucket) redirect("/payables?error=" + encodeURIComponent("Pick a maturity bucket first.") + keepBranch);
  const methodRaw = String(formData.get("method") ?? "CASH").trim();
  const method = parsePaymentMethod(methodRaw, "OTHER");
  const back = `/payables?section=payables&bucket=${bucket}${keepBranch}`;
  const fail = (message: string): never => redirect(`${back}&error=${encodeURIComponent(message)}`);

  // Expenses are paid only by those the Expenses page lets in and Payables shows them to.
  const payExpenses = pageAdmits("/finance/expenses", user) && can.viewBusinessMoney(user);
  const targets = (await bulkPayTargets(orgId, branch, bucket, undefined, expenseScope(user))).filter((t) => t.kind !== "EXPENSE" || payExpenses);
  if (targets.length === 0) fail("Nothing payable in that bucket right now.");

  let cleared = 0;
  const skipped: string[] = [];
  const today = new Date();
  for (const t of targets) {
    try {
      if (t.kind === "BILL") {
        // Pays what is still owed now, which may be less than when the page loaded.
        const bill = await prisma.supplierBill.findFirst({
          where: { id: t.id, orgId, ...branch, status: { not: "CANCELLED" } },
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
          where: { id: t.id, orgId, ...branch },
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
