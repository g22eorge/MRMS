"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { canAccessAccountantFinance } from "@/lib/finance/routes";
import { mirrorManualEntryCash, voidManualEntry } from "@/lib/accounting/post";
import { assertBooksOpen, BooksClosedError } from "@/lib/accounting/period-lock";
import { flashError } from "@/lib/flash";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { hiddenSalaryEntryIds } from "@/lib/finance/salary-privacy";

/** A closed month refuses the change: say so on the page instead of a crash. */
function booksClosedToFlash(error: unknown): never {
  if (error instanceof BooksClosedError) redirect(flashError("/finance/journal", error.message));
  throw error;
}

/**
 * Void a posted journal entry. Shared by the journal list and the page of one
 * entry, so both run the same checks.
 */
export async function voidJournalEntryAction(fd: FormData) {
  const { user: _u, org } = await requireOrgSession();
  await assertModule(_u.orgId, "INVOICING");
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const id = fd.get("id") as string;
  if ((await hiddenSalaryEntryIds(_u, _u.orgId)).includes(id)) return;
  // A posted entry is voided with a reversing entry, and an entry written
  // by a payment, refund, expense or payout is refused: voiding it would
  // leave that record with no ledger entry (lib/accounting/post.ts).
  const result = await prisma.$transaction(async (tx) => {
    const voided = await voidManualEntry(tx, { orgId: _u.orgId as string, userId: _u.id, entryId: id });
    // Till, mobile money and bank move back with it (finding 26).
    if (voided.status === "VOIDED") await mirrorManualEntryCash(tx, { orgId: _u.orgId as string, entryId: id, reverse: true });
    return voided;
  }).catch(booksClosedToFlash);
  const voidedNumber = result.status === "VOIDED" ? result.entryNumber : null;
  if (voidedNumber) {
    await writeSystemAuditEvent({
      orgId: _u.orgId,
      actorUserId: _u.id,
      entityType: "JournalEntry",
      entityId: id,
      action: "JOURNAL_ENTRY_VOIDED",
      summary: `${voidedNumber} voided with reversing entry`,
    }).catch(() => {});
  }
  revalidatePath("/finance/journal");
  revalidatePath(`/finance/journal/${id}`);
}

/** Post a draft entry. Shared by the journal list and the page of one entry. */
export async function postJournalEntryAction(fd: FormData) {
  const { user: _u, org } = await requireOrgSession();
  await assertModule(_u.orgId, "INVOICING");
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const _db = orgDb(_u.orgId);
  const id = fd.get("id") as string;
  if ((await hiddenSalaryEntryIds(_u, _u.orgId)).includes(id)) return;
  const entry = await _db.journalEntry.findFirst({ where: { id, status: "DRAFT" } });
  if (!entry) return;
  await prisma.$transaction(async (tx) => {
    // A draft dated in a closed month stays a draft (owner, 2026-12-20).
    await assertBooksOpen(tx, _u.orgId as string, entry.date);
    const posted = await tx.journalEntry.updateMany({ where: { id, orgId: _u.orgId as string, status: "DRAFT" }, data: { status: "POSTED", postedAt: new Date() } });
    // Money it moves on till, mobile money or bank shows on the bank page (finding 26).
    if (posted.count) await mirrorManualEntryCash(tx, { orgId: _u.orgId as string, entryId: id });
  }).catch(booksClosedToFlash);
  await writeSystemAuditEvent({
    orgId: _u.orgId,
    actorUserId: _u.id,
    entityType: "JournalEntry",
    entityId: id,
    action: "JOURNAL_ENTRY_POSTED",
    summary: `${entry.entryNumber} posted`,
  });
  revalidatePath("/finance/journal");
  revalidatePath(`/finance/journal/${id}`);
}

/**
 * Delete a draft entry. Shared by the journal list and the page of one entry;
 * the entry's page sends `back=list`, since the page it was on is gone.
 */
export async function deleteJournalEntryAction(fd: FormData) {
  const { user: _u, org } = await requireOrgSession();
  await assertModule(_u.orgId, "INVOICING");
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const _db = orgDb(_u.orgId);
  const id = fd.get("id") as string;
  if ((await hiddenSalaryEntryIds(_u, _u.orgId)).includes(id)) return;
  const entry = await _db.journalEntry.findFirst({ where: { id, status: "DRAFT" } });
  if (!entry) return;
  await _db.journalEntry.delete({ where: { id } });
  revalidatePath("/finance/journal");
  if (fd.get("back") === "list") redirect("/finance/journal");
}
