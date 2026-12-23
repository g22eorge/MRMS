import { loadOrgZone } from "@/lib/org-zone";
import { startOfDayIn } from "@/lib/date-ranges";
import type { Role } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { alertUsers } from "@/lib/notifications/staff-alerts";
import { branchLimit } from "@/lib/branches/scope";
import { technicianAmountDue, TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { rowToBase } from "@/lib/currency";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { can } from "@/lib/permissions";
import { issueRecurringExpense } from "@/lib/commercial/recurring-expenses";

export type PayablesCronOutcome = {
  orgId: string;
  issued: number;
  skipped: number;
  digestSent: boolean;
  digestTo: number;
};

const FINANCE_ROLES: Role[] = ["ADMIN", "MANAGER", "FINANCE", "OPS", "OPERATIONS_MANAGER"];

/**
 * Daily payables run for one org: issue due recurring-expense templates as
 * UNPAID rows, then nudge finance staff once if anything is overdue or due
 * within 7 days. Re-runs are safe: issuing is idempotent per (template,
 * period) and the digest is one unread note per user per day.
 */
export async function runPayablesForOrg(orgId: string, now = new Date()): Promise<PayablesCronOutcome> {
  const outcome: PayablesCronOutcome = { orgId, issued: 0, skipped: 0, digestSent: false, digestTo: 0 };

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, baseCurrency: true },
  });
  if (!org) return outcome;
  const baseCurrency = org.baseCurrency ?? "UGX";

  // An actor is required on created rows — the org's earliest admin, else the
  // earliest active finance user. No actor, no issuing (digest still runs).
  const actor =
    (await prisma.user.findFirst({ where: { orgId, role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } })) ??
    (await prisma.user.findFirst({ where: { orgId, isActive: true, role: { in: FINANCE_ROLES } }, orderBy: { createdAt: "asc" }, select: { id: true } }));

  const dueTemplates = await prisma.recurringExpense.findMany({
    where: { orgId, isActive: true, autoIssue: true, nextDueAt: { lte: now } },
    select: { id: true },
  });
  for (const t of dueTemplates) {
    try {
      if (!actor) {
        outcome.skipped += 1;
        continue;
      }
      const res = await issueRecurringExpense(orgId, t.id, actor.id, now);
      if (res.issued) outcome.issued += 1;
      else outcome.skipped += 1;
    } catch (error) {
      console.error(`[payables] issue template ${t.id} failed:`, error);
      outcome.skipped += 1;
    }
  }

  // ── Digest: what needs money in the next 7 days (or is already late) ──────
  // Each item by the Payables page's rules (lib/finance/payables.ts): bills
  // and expenses at what is left to pay, technician costs at cost less
  // payouts. Someone limited to a branch hears about their branch only (ADR-012).
  const weekOut = new Date(now.getTime() + 7 * 86_400_000);
  const [dueBills, openExpenses, techJobs] = await Promise.all([
    prisma.supplierBill.findMany({
      where: { orgId, status: { in: ["POSTED", "PART_PAID"] }, OR: [{ dueAt: null }, { dueAt: { lte: weekOut } }] },
      select: { branchId: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, dueAt: true },
    }),
    prisma.expense.findMany({
      where: { orgId, paidAt: null, voidedAt: null, OR: [{ dueAt: null }, { dueAt: { lte: weekOut } }] },
      select: { branchId: true, category: true, amount: true, paidAmount: true, currency: true, exchangeRateToBase: true },
    }),
    prisma.job.findMany({
      where: { orgId, repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_COST_DUE_STATUSES] } },
      select: { id: true, branchId: true, externalPaid: true, externalTechFee: true, externalTechBill: true },
    }),
  ]);
  const toBase = (amount: number, curr?: string | null, rate?: number | null) =>
    rowToBase({ amount, currency: curr ?? baseCurrency, exchangeRateToBase: rate ?? null }, baseCurrency);
  // No fallbacks on these reads: an empty answer said "nothing due" or counted
  // every technician cost as unpaid when the database only failed. The job
  // fails instead, and the scheduled job records it (owner, 2026-12-20).
  const payoutTotals = await getTechnicianPayoutTotalsByJobIds(techJobs.map((j) => j.id), orgId);
  type Item = { kind: "bill" | "expense" | "tech"; branchId: string; amount: number; overdue: boolean; salary?: boolean };
  const items: Item[] = [
    ...dueBills.map((b) => ({
      kind: "bill" as const,
      branchId: b.branchId,
      amount: toBase(Math.max(0, b.totalAmount - b.paidAmount), b.currency, b.exchangeRateToBase),
      overdue: Boolean(b.dueAt && b.dueAt.getTime() < now.getTime()),
    })),
    ...openExpenses.map((e) => ({
      kind: "expense" as const,
      branchId: e.branchId,
      amount: toBase(Math.max(0, e.amount - e.paidAmount), e.currency, e.exchangeRateToBase),
      overdue: false,
      salary: e.category === "SALARIES",
    })),
    ...techJobs.map((j) => ({
      kind: "tech" as const,
      branchId: j.branchId,
      amount: technicianAmountDue(j, (payoutTotals as Map<string, { paidAmount: number }>).get(j.id)?.paidAmount ?? 0),
      overdue: false,
    })),
  ].filter((item) => item.amount > 0);
  if (items.length === 0) return outcome;

  const digestFor = (mine: Item[]) => {
    const count = (kind: Item["kind"]) => mine.filter((i) => i.kind === kind).length;
    const [bills, expenses, techs] = [count("bill"), count("expense"), count("tech")];
    const parts = [
      bills > 0 ? `${bills} bill${bills !== 1 ? "s" : ""}` : null,
      expenses > 0 ? `${expenses} open expense${expenses !== 1 ? "s" : ""}` : null,
      techs > 0 ? `${techs} tech payout${techs !== 1 ? "s" : ""}` : null,
    ].filter(Boolean) as string[];
    const total = mine.reduce((sum, i) => sum + i.amount, 0);
    const overdueBills = mine.filter((i) => i.overdue).length;
    const title = overdueBills > 0
      ? `${overdueBills} overdue payable${overdueBills !== 1 ? "s" : ""} need money`
      : "Payables due in the next 7 days";
    return { title, message: `${parts.join(" · ")} ≈ ${baseCurrency} ${Math.round(total).toLocaleString()} open. See Payables.` };
  };

  const recipients = await prisma.user.findMany({
    where: { orgId, isActive: true, role: { in: FINANCE_ROLES } },
    select: { id: true, role: true, branchId: true, permissionGrants: { select: { permission: true } } },
  });
  const startOfDay = startOfDayIn(now, await loadOrgZone(orgId));
  for (const u of recipients) {
    const person = { role: u.role, permissions: u.permissionGrants.map((g) => g.permission) };
    if (!can.viewBusinessMoney(person)) continue;
    const limit = branchLimit(u);
    const seen = can.viewSalaries(person) ? items : items.filter((i) => !i.salary);
    const mine = limit ? seen.filter((i) => i.branchId === limit) : seen;
    if (mine.length === 0) continue;
    const already = await prisma.notification.findFirst({
      where: { orgId, userId: u.id, type: "PAYABLE_DUE", isRead: false, createdAt: { gte: startOfDay } },
      select: { id: true },
    }).catch(() => null);
    if (already) continue;
    await alertUsers(orgId, [u.id], { type: "PAYABLE_DUE", ...digestFor(mine) }).catch(() => 0);
    outcome.digestTo += 1;
  }
  outcome.digestSent = outcome.digestTo > 0;
  return outcome;
}
