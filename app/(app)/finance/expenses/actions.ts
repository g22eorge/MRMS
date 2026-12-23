"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { deleteBlobObject } from "@/lib/blob-storage";
import { branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { deleteUnpaidExpense, voidExpense } from "@/lib/finance/expense-books";
import { expenseScope } from "@/lib/finance/expense-scope";
import { assertModule } from "@/lib/module-access";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { prisma } from "@/lib/prisma";

/** Who may void or delete an expense: administrators, as deleting always was. */
const canCorrect = (role: string) => role === "ADMIN";

const failTo = (formData: FormData) => (message: string): never =>
  redirect(withBranchParam(`/finance/expenses?error=${encodeURIComponent(message)}`, formData));

function rethrowRedirect(error: unknown) {
  if (error instanceof Error && "digest" in error) throw error;
}

/** Void: kept on file, marked void, and its entries taken back (lib/finance/expense-books.ts). */
export async function voidExpenseAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!canCorrect(user.role)) redirect("/dashboard");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const fail = failTo(formData);

  const expenseId = String(formData.get("expenseId") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (!expenseId) return;
  if (!reason) fail("Say why it is void.");

  let voided = "";
  await prisma.$transaction(async (tx) => {
    // An expense of another branch is treated as not there (ADR-012).
    const own = await tx.expense.findFirst({ where: { id: expenseId, orgId, ...branchWhere(user) }, select: { id: true } });
    if (!own) throw new Error("Expense not found.");
    ({ expenseNumber: voided } = await voidExpense(tx, { orgId, userId: user.id, expenseId, reason }));
  }).catch((error: unknown) => {
    rethrowRedirect(error);
    fail(error instanceof Error ? error.message : "Could not void the expense.");
  });

  await writeSystemAuditEvent({
    orgId, entityType: "Expense", entityId: expenseId, action: "EXPENSE_VOIDED",
    summary: `${voided} void: ${reason}`, actorUserId: user.id,
  }).catch(() => {});
  revalidatePath("/finance/expenses");
  revalidatePath("/payables");
  redirect(withBranchParam("/finance/expenses", formData));
}

/** Delete one nothing was paid on. Anything paid is voided instead. */
export async function deleteExpenseAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!canCorrect(user.role)) redirect("/dashboard");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const fail = failTo(formData);

  const expenseId = String(formData.get("expenseId") ?? "").trim();
  if (!expenseId) return;

  let deleted: { expenseNumber: string; description: string; storage: string[] } | null = null;
  await prisma.$transaction(async (tx) => {
    const own = await tx.expense.findFirst({ where: { id: expenseId, orgId, ...branchWhere(user) }, select: { id: true } });
    if (!own) throw new Error("Expense not found.");
    deleted = await deleteUnpaidExpense(tx, { orgId, userId: user.id, expenseId });
  }).catch((error: unknown) => {
    rethrowRedirect(error);
    fail(error instanceof Error ? error.message : "Could not delete the expense.");
  });
  const gone = deleted as { expenseNumber: string; description: string; storage: string[] } | null;
  if (!gone) return;
  for (const key of gone.storage) await deleteBlobObject(key).catch(() => undefined);

  await writeSystemAuditEvent({
    orgId, entityType: "Expense", entityId: expenseId, action: "EXPENSE_DELETED",
    summary: `Deleted ${gone.expenseNumber} — ${gone.description}`, actorUserId: user.id,
  }).catch(() => {});
  revalidatePath("/finance/expenses");
  revalidatePath("/payables");
  redirect(withBranchParam("/finance/expenses", formData));
}

/** Take a receipt off an expense. */
export async function removeExpenseFileAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const fileId = String(formData.get("fileId") ?? "").trim();
  if (!fileId) return;
  const file = await prisma.expenseFile.findFirst({
    where: { id: fileId, orgId, expense: { orgId, ...branchWhere(user), ...expenseScope(user) } },
    select: { id: true, fileName: true, storageKey: true, url: true, expense: { select: { id: true, expenseNumber: true } } },
  });
  if (!file) return;
  await prisma.expenseFile.deleteMany({ where: { id: file.id, orgId } });
  await deleteBlobObject(file.storageKey || file.url).catch(() => undefined);
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "Expense", entityId: file.expense.id,
    action: "EXPENSE_FILE_REMOVED", summary: `${file.fileName} removed from expense ${file.expense.expenseNumber}`,
  }).catch(() => {});
  revalidatePath("/finance/expenses");
}
