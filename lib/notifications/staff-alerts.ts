/**
 * Staff alerts: the notifications in the bell.
 *
 * Who gets an alert is decided here and nowhere else (ADR-007): the org's
 * operational staff (ADMIN, MANAGER, OPS), each filtered by their own
 * notification preferences, or a named set of users. Every Notification row
 * is written through alertStaff or alertUsers.
 *
 * Messages to clients are lib/notifications/client-messages.ts.
 */
import { branchLimit } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { NotificationChannel, type NotificationType, type Prisma, type Role } from "@prisma/client";

/**
 * Staff who receive operational alerts (status changes, approvals, payments,
 * new jobs, payouts, stock, billing, portal activity). This used to be
 * written four ways: ADMIN + OPS for status alerts, ADMIN + MANAGER for
 * payment, new-job and payout alerts, ADMIN + OPS with no preference check
 * for billing and portal alerts, and a fourth copy for stock.
 */
const ALERT_STAFF_ROLES = ["ADMIN", "MANAGER", "OPS"] as const;

export type StaffAlert = {
  type: NotificationType;
  title: string;
  message: string;
  jobId?: string;
};

/** A NotificationPreferences switch a user can turn an alert off with. */
export type StaffAlertPreference = {
  [K in keyof Prisma.NotificationPreferencesGetPayload<object>]: K extends `notify${string}` ? K : never;
}[keyof Prisma.NotificationPreferencesGetPayload<object>];

/**
 * Alert the org's operational staff. With a preference, a user who has
 * turned that switch off is skipped; a user with no preferences saved gets
 * everything. Staff limited to one branch get only that branch's alerts
 * (ADR-012, finding 76): the branch is the one given, else the job's.
 * Returns how many alerts were written.
 */
export async function alertStaff(
  orgId: string,
  alert: StaffAlert,
  opts: {
    preference?: StaffAlertPreference;
    branchId?: string | null;
    roles?: readonly Role[];
    /** What someone who may not see costs (ADR-016) is told instead; null tells them nothing. */
    withoutCosts?: string | null;
  } = {},
): Promise<number> {
  const users = await prisma.user.findMany({
    where: { orgId, role: { in: [...(opts.roles ?? ALERT_STAFF_ROLES)] }, isActive: true },
    select: { id: true, role: true, branchId: true, notificationPreferences: true, permissionGrants: { select: { permission: true } } },
  });
  const branchId = opts.branchId !== undefined ? opts.branchId : await jobBranch(orgId, alert.jobId);
  const preference = opts.preference;
  const eligible = users
    .filter((u) => !branchId || !branchLimit(u) || branchLimit(u) === branchId)
    .filter((u) => !preference || (u.notificationPreferences as Record<string, unknown> | null)?.[preference] !== false);
  if (opts.withoutCosts === undefined) return writeAlerts(orgId, eligible.map((u) => u.id), alert);
  const seesCosts = (u: (typeof eligible)[number]) => can.viewCosts({ role: u.role, permissions: u.permissionGrants.map((g) => g.permission) });
  const told = await writeAlerts(orgId, eligible.filter(seesCosts).map((u) => u.id), alert);
  if (opts.withoutCosts === null) return told;
  return told + await writeAlerts(orgId, eligible.filter((u) => !seesCosts(u)).map((u) => u.id), { ...alert, message: opts.withoutCosts });
}

async function jobBranch(orgId: string, jobId: string | undefined): Promise<string | null> {
  if (!jobId) return null;
  const job = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { branchId: true } });
  return job?.branchId ?? null;
}

/**
 * Alert particular users: a job's assignee, an approver, the finance
 * recipients of a digest. No preference check; the caller chose them.
 */
export async function alertUsers(orgId: string, userIds: string[], alert: StaffAlert): Promise<number> {
  return writeAlerts(orgId, userIds, alert);
}

async function writeAlerts(orgId: string, userIds: string[], alert: StaffAlert): Promise<number> {
  if (userIds.length === 0) return 0;
  const result = await prisma.notification.createMany({
    data: userIds.map((userId) => ({
      type: alert.type,
      title: alert.title,
      message: alert.message,
      jobId: alert.jobId,
      userId,
      channel: NotificationChannel.DASHBOARD,
      orgId,
    })),
  });
  return result.count;
}

/** Alerts that carry what the business pays, left out for someone who may not see costs (ADR-016). */
const costAlerts = (hide?: boolean) =>
  hide ? { type: { notIn: ["PAYOUT_GENERATED", "PAYABLE_DUE"] satisfies NotificationType[] } } : {};

export async function getUnreadNotifications(userId: string, limit = 20, opts?: { includeClient?: boolean; hideCosts?: boolean }) {
  const includeClient = opts?.includeClient ?? false;
  return prisma.notification.findMany({
    where: {
      userId,
      isRead: false,
      ...costAlerts(opts?.hideCosts),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      job: {
        select: {
          id: true,
          jobNumber: true,
          assignedToId: true,
          branchId: true,
          ...(includeClient ? { client: { select: { fullName: true, phone: true, organization: true } } } : {}),
        },
      },
    },
  });
}

export async function getAllNotifications(userId: string, limit = 50, opts?: { includeClient?: boolean; hideCosts?: boolean }) {
  const includeClient = opts?.includeClient ?? false;
  return prisma.notification.findMany({
    where: { userId, ...costAlerts(opts?.hideCosts) },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      job: {
        select: {
          id: true,
          jobNumber: true,
          assignedToId: true,
          branchId: true,
          ...(includeClient ? { client: { select: { fullName: true, phone: true, organization: true } } } : {}),
        },
      },
    },
  });
}

export async function markNotificationAsRead(userId: string, notificationId: string) {
  return prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

export async function markAllNotificationsAsRead(userId: string) {
  return prisma.notification.updateMany({
    where: {
      userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

export async function getUnreadCount(userId: string, opts?: { hideCosts?: boolean }) {
  return prisma.notification.count({
    where: {
      userId,
      isRead: false,
      ...costAlerts(opts?.hideCosts),
    },
  });
}

export async function getUserPreferences(userId: string) {
  let prefs = await prisma.notificationPreferences.findUnique({
    where: { userId },
  });

  if (!prefs) {
    prefs = await prisma.notificationPreferences.create({
      data: { userId },
    });
  }

  return prefs;
}

export async function updateUserPreferences(
  userId: string,
  data: {
    notifyStatusChange?: boolean;
    notifyApprovalNeeded?: boolean;
    notifyJobAssigned?: boolean;
    notifyEstimateSubmitted?: boolean;
    notifyPaymentReceived?: boolean;
    notifyPayoutGenerated?: boolean;
    notifyTimelineUpdated?: boolean;
    notifyDelayNote?: boolean;
    emailEnabled?: boolean;
    notifyStockAlert?: boolean;
    notifyJobCreated?: boolean;
    notifyRepairRequest?: boolean;
    notifyQuotationStatus?: boolean;
    notifyLeadStatus?: boolean;
    notifyPurchaseRequest?: boolean;
    notifyStockMovement?: boolean;
    notifyFieldVisit?: boolean;
    notifyCreditNote?: boolean;
    notifyMorningSummary?: boolean;
  }
) {
  return prisma.notificationPreferences.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}
