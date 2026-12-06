/**
 * Deleting a staff account.
 *
 * An account nothing else points at is removed outright. One that has done
 * work here cannot be: more than fifty kinds of record name who created or
 * handled them. For those the row stays, so old jobs, invoices and the audit
 * log still show the person's name, and everything that makes it an account
 * goes: sign-in, sessions, two-step sign-in, access grants, group membership,
 * notifications, email, phone and picture. `deletedAt` marks it, and user
 * lists leave marked rows out. The email is replaced so it can be used again.
 *
 * The caller checks who is asking (an administrator, not themselves, not a
 * reserved platform address); this module checks the business it belongs to.
 */
import type { Db, TxClient } from "@/lib/prisma";
import { describeOpenWork, openWork, openWorkTotal } from "@/lib/users/handover";
import { userHistory } from "@/lib/users/user-history";

export type DeleteUserResult =
  | { status: "DELETED"; name: string; role: string; createdAt: Date; keptForHistory: boolean; history: string[] }
  | { status: "NOT_FOUND" }
  | { status: "OPEN_WORK"; name: string; message: string };

/** The address a removed account is left with. Never deliverable, always unique. */
export function removedEmail(userId: string): string {
  return `removed-${userId}@removed.invalid`;
}

async function stripAccount(tx: TxClient, userId: string) {
  await tx.session.deleteMany({ where: { userId } });
  await tx.account.deleteMany({ where: { userId } });
  await tx.twoFactor.deleteMany({ where: { userId } });
  await tx.userPermission.deleteMany({ where: { userId } });
  await tx.userGroupMember.deleteMany({ where: { userId } });
  await tx.notificationPreferences.deleteMany({ where: { userId } });
  await tx.notification.deleteMany({ where: { userId } });
  await tx.user.update({
    where: { id: userId },
    data: {
      email: removedEmail(userId),
      emailVerified: false,
      phone: null,
      image: null,
      isActive: false,
      twoFactorEnabled: false,
      mustChangePassword: false,
      deletedAt: new Date(),
    },
  });
}

export async function deleteUserAccount(
  db: Db,
  { orgId, targetId }: { orgId: string; targetId: string },
): Promise<DeleteUserResult> {
  const target = await db.user.findFirst({
    where: { id: targetId, orgId, deletedAt: null },
    select: { id: true, name: true, role: true, isActive: true, createdAt: true },
  });
  if (!target) return { status: "NOT_FOUND" };
  const base = { name: target.name, role: target.role, createdAt: target.createdAt };

  const history = await userHistory(db, targetId);

  if (history.length === 0) {
    try {
      await db.$transaction(async (tx) => {
        await tx.notification.deleteMany({ where: { userId: targetId } });
        await tx.user.delete({ where: { id: targetId } });
      });
      return { status: "DELETED", ...base, keptForHistory: false, history };
    } catch {
      // A link the history check does not know about refused the delete.
      // Nothing was removed; fall through and keep the row for it.
    }
  }

  // Work still in this person's name would be left with nobody. Archiving
  // asks who takes it over; deleting does not, so it waits for that.
  if (target.isActive) {
    const work = await openWork(db, orgId, targetId);
    if (openWorkTotal(work) > 0) {
      return {
        status: "OPEN_WORK",
        name: target.name,
        message: `${target.name} still has ${describeOpenWork(work)}. Archive the account first to hand that work to someone else, then delete it.`,
      };
    }
  }

  await db.$transaction((tx) => stripAccount(tx, targetId));
  return { status: "DELETED", ...base, keptForHistory: true, history: history.length > 0 ? history : ["other records"] };
}
