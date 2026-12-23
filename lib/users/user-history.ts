/**
 * What a staff account has left behind, and so whether it can be deleted.
 *
 * A user is linked from more than fifty kinds of record. Deleting one who
 * created a job or took a payment would either fail or blank out who did it,
 * so an account is removed outright only when nothing but its own sign-in and
 * settings rows point at it. Anyone else keeps their row and name and loses
 * the account itself; see lib/users/delete-user.
 *
 * The list of links is read from the datamodel, so a new "created by" column
 * counts as history the day it is added. Columns that hold a user id without a
 * declared relation cannot be discovered that way and are listed by hand;
 * tests/unit/user-history.test.ts fails when one appears that is not classified.
 */
import { Prisma } from "@prisma/client";

import type { Db, TxClient } from "@/lib/prisma";

export type UserLink = { model: string; column: string };

/** Rows that belong to the account itself and are removed with it. */
export const GOES_WITH_ACCOUNT: ReadonlySet<string> = new Set([
  "Session.userId",
  "Account.userId",
  "TwoFactor.userId",
  "UserPermission.userId",
  "UserGroupMember.userId",
  "NotificationPreferences.userId",
  "Notification.userId",
  // Changes other people made to this account. They are not removed: the
  // entry keeps the account's name and empties the id (migration
  // 20261208180000). What the account itself changed (actorUserId) is history.
  "UserAccessAudit.targetUserId",
]);

/** Columns that hold a staff user's id with no relation declared. */
export const UNDECLARED_LINKS: readonly UserLink[] = [
  { model: "SystemAuditEvent", column: "actorUserId" },
  { model: "JobAssignmentHistory", column: "assignedToId" },
  { model: "JobAssignmentHistory", column: "assignedById" },
  { model: "JobStatusHistory", column: "changedById" },
  { model: "ClientMergeRecord", column: "mergedById" },
  { model: "Photo", column: "uploadedById" },
  { model: "SupplierBillFile", column: "uploadedById" },
  { model: "ExpenseFile", column: "uploadedById" },
  { model: "Expense", column: "voidedById" },
  { model: "StaffAdvance", column: "undoneById" },
  { model: "Payslip", column: "undoneById" },
  { model: "SupplierCredit", column: "createdById" },
  { model: "SupplierCreditUse", column: "createdById" },
  { model: "ItemSerial", column: "createdById" },
  { model: "PortalUser", column: "createdById" },
  { model: "AiFeedback", column: "userId" },
  { model: "AiPromptLog", column: "userId" },
  { model: "SystemAnnouncement", column: "createdById" },
  { model: "CashierShift", column: "cashierId" },
  { model: "CashierShift", column: "closedById" },
];

/** Every declared relation from another record to a user. */
export function declaredUserLinks(): UserLink[] {
  return Prisma.dmmf.datamodel.models.flatMap((model) =>
    model.fields
      .filter((field) => field.kind === "object" && field.type === "User" && (field.relationFromFields?.length ?? 0) === 1)
      .map((field) => ({ model: model.name, column: String(field.relationFromFields![0]) })),
  );
}

/** The links that make an account one with history. */
export function historyLinks(): UserLink[] {
  return [...declaredUserLinks(), ...UNDECLARED_LINKS].filter((link) => !GOES_WITH_ACCOUNT.has(`${link.model}.${link.column}`));
}

const PLAIN_NAMES: Record<string, string> = {
  Job: "jobs",
  JobAssignmentHistory: "jobs",
  JobStatusHistory: "jobs",
  Invoice: "invoices",
  Quotation: "quotations",
  Payment: "payments",
  Receipt: "receipts",
  Refund: "refunds",
  CreditNote: "credit notes",
  DeliveryNote: "delivery notes",
  Sale: "sales",
  Expense: "expenses",
  ExpensePayment: "expenses",
  StaffPay: "salaries",
  StaffAdvance: "salaries",
  Payslip: "salaries",
  Lead: "leads",
  LeadActivity: "leads",
  FieldVisit: "field visits",
  Complaint: "complaints",
  ClientNote: "client notes",
  AuditLog: "activity records",
  SystemAuditEvent: "activity records",
  UserAccessAudit: "access changes",
  UserInvite: "invitations",
  SalesTarget: "sales targets",
  Photo: "photos",
  SupplierBillFile: "supplier bills",
  ExpenseFile: "expense receipts",
  SupplierCredit: "supplier credit notes",
  SupplierCreditUse: "supplier credit notes",
};

/** "PartStockTransaction" reads as "part stock transactions". */
export function plainName(model: string): string {
  return PLAIN_NAMES[model] ?? `${model.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}s`;
}

function delegateName(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

type Finder = { findFirst(args: { where: Record<string, string>; select: { id: true } }): Promise<{ id: string } | null> };

/**
 * The kinds of record that point at this user, in plain words and without
 * repeats. An empty list means the account can be removed outright.
 */
export async function userHistory(db: Db | TxClient, userId: string): Promise<string[]> {
  const delegates = db as unknown as Record<string, Finder>;
  const found = await Promise.all(
    historyLinks().map(async (link) => {
      const row = await delegates[delegateName(link.model)].findFirst({ where: { [link.column]: userId }, select: { id: true } });
      return row ? plainName(link.model) : null;
    }),
  );
  return [...new Set(found.filter((name): name is string => name !== null))];
}

export type AccessChangeRow = { action: string; detail: string | null; createdAt: Date; actorUser: { name: string } | null };

/**
 * The access changes made to an account, as they are kept when the account is
 * deleted. The rows stay too, with the names kept on them (migration
 * 20261208180000); the deletion's own audit entry also carries them, so one
 * entry says who changed what, and when.
 */
export function accessChangesKept(rows: AccessChangeRow[]): { at: string; action: string; detail: string | null; by: string }[] {
  return rows.map((row) => ({
    at: row.createdAt.toISOString(),
    action: row.action,
    detail: row.detail,
    by: row.actorUser?.name ?? "Unknown",
  }));
}
