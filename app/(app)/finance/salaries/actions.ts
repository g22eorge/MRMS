"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { BooksClosedError } from "@/lib/accounting/period-lock";
import { branchForNewRecord } from "@/lib/branches/scope";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { isPaymentMethod } from "@/lib/constants/payment-methods";
import { formatMoney } from "@/lib/currency";
import { paidAtFromDayKey } from "@/lib/date-eat";
import { assertModule } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { hasUgandaTaxes } from "@/lib/payroll/calculate";
import { currentPayMonth, isPayMonth, payMonthName } from "@/lib/payroll/months";
import { giveAdvance, paySalaries, PayrollError, staffName, undoAdvance, undoPayslip, type PayLine } from "@/lib/payroll/pay";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

import type { SalariesResult } from "./SalariesForm";

const LIST = "/finance/salaries";

/** Administrators set pay and pay it (ADR-017); people given salaries only look. */
async function payrollContext(kind: "GENERAL" | "PAYMENT") {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!pageAdmits("/finance/salaries", user) || !can.managePay(user)) redirect("/dashboard");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind });
  return { user, orgId, org, currency: org.baseCurrency ?? "UGX" };
}

const text = (formData: FormData, key: string, max = 200) => String(formData.get(key) ?? "").trim().slice(0, max);

/** A refusal worded for the person; anything else is a fault and is thrown. */
function refusal(error: unknown): { error: string } {
  if (error instanceof PayrollError || error instanceof BooksClosedError) return { error: error.message };
  throw error;
}

const audit = (orgId: string, actorUserId: string, entityType: string, entityId: string, action: string, summary: string) =>
  writeSystemAuditEvent({ orgId, actorUserId, entityType, entityId, action, summary }).catch(() => {});

function refreshMoney() {
  for (const path of [LIST, "/finance/expenses", "/payables"]) revalidatePath(path);
}

/** Add someone to the pay list, or change what they are paid from now on. */
export async function savePersonAction(formData: FormData): Promise<SalariesResult> {
  const { user, orgId, currency } = await payrollContext("GENERAL");
  const id = text(formData, "id");
  const monthlyPay = Number(text(formData, "monthlyPay"));
  const method = text(formData, "method");
  if (!Number.isFinite(monthlyPay) || monthlyPay < 0 || !text(formData, "monthlyPay")) return { error: "Enter the monthly pay as a number." };
  if (!isPaymentMethod(method)) return { error: "Say how they are paid." };
  const taxes = hasUgandaTaxes(currency);
  const data = {
    monthlyPay: Math.round(monthlyPay * 100) / 100,
    method,
    paye: taxes && formData.get("paye") === "on",
    nssf: taxes && formData.get("nssf") === "on",
    tin: text(formData, "tin", 20) || null,
    nssfNumber: text(formData, "nssfNumber", 30) || null,
  };
  const branchId = text(formData, "branchId");
  const paid = `${formatMoney(data.monthlyPay, currency)} a month${data.paye ? ", PAYE" : ""}${data.nssf ? ", NSSF" : ""}`;

  if (id) {
    const person = await prisma.staffPay.findFirst({
      where: { id, orgId },
      select: { id: true, name: true, userId: true, branchId: true, monthlyPay: true, user: { select: { name: true } } },
    });
    if (!person) return { error: "That person is not on the pay list." };
    const typed = text(formData, "name", 120);
    if (!person.userId && !typed) return { error: "Enter their name." };
    await prisma.staffPay.updateMany({
      where: { id, orgId },
      data: { ...data, ...(person.userId ? {} : { name: typed }), branchId: await branchForNewRecord(prisma, orgId, null, branchId || person.branchId) },
    });
    await audit(orgId, user.id, "StaffPay", id, "STAFF_PAY_CHANGED", `${staffName(person)}: ${formatMoney(person.monthlyPay, currency)} to ${paid}`);
  } else {
    const userId = text(formData, "userId") || null;
    // Outside technicians are paid per job, through payouts.
    const account = userId
      ? await prisma.user.findFirst({
          where: { id: userId, orgId, ...CAN_BE_GIVEN_WORK, role: { not: "TECHNICIAN_EXTERNAL" }, staffPay: null },
          select: { name: true, branchId: true },
        })
      : null;
    if (userId && !account) return { error: "That person is already on the pay list, or can't be added." };
    const name = account?.name ?? text(formData, "name", 120);
    if (!name) return { error: "Enter their name." };
    const created = await prisma.staffPay.create({
      data: { ...data, orgId, userId, name, branchId: await branchForNewRecord(prisma, orgId, account, branchId || null) },
      select: { id: true },
    });
    await audit(orgId, user.id, "StaffPay", created.id, "STAFF_PAY_ADDED", `${name}: ${paid}`);
  }
  revalidatePath(LIST);
  redirect(LIST);
}

/** Stop paying someone, or start again. What they were paid stays. */
export async function stopOrResumeAction(formData: FormData): Promise<void> {
  const { user, orgId } = await payrollContext("GENERAL");
  const id = text(formData, "id");
  const person = await prisma.staffPay.findFirst({ where: { id, orgId }, select: { name: true, stoppedAt: true, user: { select: { name: true } } } });
  // What was asked for, not the opposite of what is stored: two people pressing Stop must not start them again.
  const stop = text(formData, "to") === "stop";
  if (!person || stop === Boolean(person.stoppedAt)) return revalidatePath(LIST);
  await prisma.staffPay.updateMany({ where: { id, orgId }, data: { stoppedAt: stop ? new Date() : null } });
  await audit(orgId, user.id, "StaffPay", id, stop ? "STAFF_PAY_STOPPED" : "STAFF_PAY_RESUMED", staffName(person));
  revalidatePath(LIST);
}

function paidDay(raw: string, zone: string | null | undefined): Date | { error: string } {
  const at = paidAtFromDayKey(raw, { zone });
  if (!at) return { error: "Enter a valid date." };
  if (at.getTime() > Date.now() + 60_000) return { error: "The date can't be in the future." };
  return at;
}

export async function giveAdvanceAction(formData: FormData): Promise<SalariesResult> {
  const { user, orgId, org, currency } = await payrollContext("PAYMENT");
  const givenAt = paidDay(text(formData, "givenAt"), org.timezone);
  if ("error" in givenAt) return givenAt;
  const method = text(formData, "method");
  if (!isPaymentMethod(method)) return { error: "Say how it was paid." };
  const amount = Number(text(formData, "amount"));
  try {
    const advance = await giveAdvance({
      orgId, userId: user.id, currency, staffPayId: text(formData, "id"), amount, method, givenAt, note: text(formData, "note") || null,
    });
    await audit(orgId, user.id, "StaffAdvance", advance.id, "STAFF_ADVANCE_GIVEN", `${advance.name}: ${formatMoney(amount, currency)}`);
  } catch (error) {
    return refusal(error);
  }
  refreshMoney();
  redirect(LIST);
}

export async function undoAdvanceAction(formData: FormData): Promise<void> {
  const { user, orgId, currency } = await payrollContext("PAYMENT");
  const advanceId = text(formData, "advanceId");
  let problem = "";
  try {
    const undone = await undoAdvance({ orgId, userId: user.id, advanceId, reason: "Advance recorded by mistake" });
    await audit(orgId, user.id, "StaffAdvance", advanceId, "STAFF_ADVANCE_UNDONE", `${undone.name}: ${formatMoney(undone.amount, currency)}`);
  } catch (error) {
    problem = refusal(error).error;
  }
  refreshMoney();
  redirect(problem ? `${LIST}?error=${encodeURIComponent(problem)}` : LIST);
}

function readLines(raw: string): PayLine[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(rows) || rows.length > 500) return null;
  const lines: PayLine[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const method = String(row?.method ?? "");
    const [basicPay, extraPay, advanceTaken] = [row?.basicPay, row?.extraPay, row?.advanceTaken];
    if (typeof row?.staffPayId !== "string" || !isPaymentMethod(method)) return null;
    if (typeof basicPay !== "number" || typeof extraPay !== "number" || typeof advanceTaken !== "number") return null;
    lines.push({
      staffPayId: row.staffPayId, basicPay, extraPay, advanceTaken, method,
      extraNote: String(row.extraNote ?? "").trim().slice(0, 120) || null,
    });
  }
  return lines;
}

export async function paySalariesAction(formData: FormData): Promise<SalariesResult> {
  const { user, orgId, org, currency } = await payrollContext("PAYMENT");
  const month = text(formData, "month");
  if (!isPayMonth(month, currentPayMonth(new Date(), org.timezone))) return { error: "Pick a month up to this one." };
  const paidAt = paidDay(text(formData, "paidAt"), org.timezone);
  if ("error" in paidAt) return paidAt;
  const lines = readLines(String(formData.get("lines") ?? ""));
  if (!lines) return { error: "Check the amounts and try again." };
  try {
    const paid = await paySalaries({ orgId, userId: user.id, currency, month, paidAt, lines, expectedTotal: Number(formData.get("total")) });
    await audit(orgId, user.id, "Payslip", month, "SALARIES_PAID", `${payMonthName(month)}: ${formatMoney(paid.total, currency)} to ${paid.people} ${paid.people === 1 ? "person" : "people"}`);
  } catch (error) {
    return refusal(error);
  }
  refreshMoney();
  redirect(`${LIST}/${month}`);
}

export async function undoPayslipAction(formData: FormData): Promise<void> {
  const { user, orgId } = await payrollContext("PAYMENT");
  const month = text(formData, "month", 7);
  const back = /^\d{4}-\d{2}$/.test(month) ? `${LIST}/${month}` : LIST;
  const payslipId = text(formData, "payslipId");
  const reason = text(formData, "reason", 300);
  let problem = reason ? "" : "Say why you are undoing it.";
  if (!problem) {
    try {
      const undone = await undoPayslip({ orgId, userId: user.id, payslipId, reason });
      await audit(orgId, user.id, "Payslip", payslipId, "PAYSLIP_UNDONE", `${undone.name}, ${payMonthName(undone.month)}: ${reason}`);
    } catch (error) {
      problem = refusal(error).error;
    }
  }
  refreshMoney();
  redirect(problem ? `${back}?error=${encodeURIComponent(problem)}` : back);
}
