"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { canAccessAccountantFinance } from "@/lib/finance/routes";
import { voidManualEntry } from "@/lib/accounting/post";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";

/**
 * Void a posted journal entry. Shared by the journal list and the page of one
 * entry, so both run the same checks.
 */
export async function voidJournalEntryAction(fd: FormData) {
  const { user: _u, org } = await requireOrgSession();
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const id = fd.get("id") as string;
  // A posted entry is voided with a reversing entry, and an entry written
  // by a payment, refund, expense or payout is refused: voiding it would
  // leave that record with no ledger entry (lib/accounting/post.ts).
  const result = await prisma.$transaction((tx) =>
    voidManualEntry(tx, { orgId: _u.orgId as string, userId: _u.id, entryId: id }),
  );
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
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const _db = orgDb(_u.orgId);
  const id = fd.get("id") as string;
  const entry = await _db.journalEntry.findFirst({ where: { id, status: "DRAFT" } });
  if (!entry) return;
  await _db.journalEntry.update({ where: { id }, data: { status: "POSTED", postedAt: new Date() } });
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
  if (!_u.orgId) return;
  if (!canAccessAccountantFinance(_u.role)) return;
  assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
  const _db = orgDb(_u.orgId);
  const id = fd.get("id") as string;
  const entry = await _db.journalEntry.findFirst({ where: { id, status: "DRAFT" } });
  if (!entry) return;
  await _db.journalEntry.delete({ where: { id } });
  revalidatePath("/finance/journal");
  if (fd.get("back") === "list") redirect("/finance/journal");
}
