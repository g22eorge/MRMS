import type { Prisma } from "@prisma/client";

import { prisma, type Db, type TxClient } from "@/lib/prisma";

/**
 * Writing to the audit record.
 *
 * There are two tables, for a reason of shape and not of meaning: `AuditLog`
 * is a job's history (it needs a job and a person), `SystemAuditEvent` is
 * everything else. This module is the only writer of both, and `lib/audit/read`
 * reads them as one record. Neither table is ever updated or deleted from.
 *
 * `recordAudit` is the way in. An entry that names a job goes to that job's
 * history; any other goes to the system record.
 */

export type AuditEntry = {
  orgId?: string | null;
  actorUserId?: string | null;
  /** Names a job: the entry is written to that job's history. Needs `orgId` and `actorUserId`. */
  jobId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  summary?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
};

function safeJson(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

/**
 * One row of a job's history, as a query that has not run yet, for the callers
 * that put it in a transaction or a batch of their own. Everything else uses
 * `recordAudit`.
 */
export function jobHistoryWrite(db: Db | TxClient, data: Prisma.AuditLogUncheckedCreateInput) {
  return db.auditLog.create({ data });
}

async function write(entry: AuditEntry, db: Db | TxClient) {
  if (entry.jobId) {
    if (!entry.orgId || !entry.actorUserId) throw new Error(`audit ${entry.action}: a job entry needs an organisation and a person`);
    await jobHistoryWrite(db, {
      orgId: entry.orgId,
      jobId: entry.jobId,
      userId: entry.actorUserId,
      action: entry.action,
      detail: entry.summary ?? null,
    });
    return;
  }
  await db.systemAuditEvent.create({
    data: {
      orgId: entry.orgId ?? null,
      actorUserId: entry.actorUserId ?? null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      summary: entry.summary ?? null,
      beforeJson: safeJson(entry.before),
      afterJson: safeJson(entry.after),
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent ?? null,
    },
  });
}

/**
 * Record that something happened. Returns whether it was written.
 *
 * Given the caller's transaction as `db`, the entry is part of it: a failure
 * throws and the transaction fails, so the change and its record stand or fall
 * together. Without one the change has usually already been saved, so a
 * failure does not throw into the caller; it is reported to the error log,
 * where it can be seen, and the answer is `false`.
 */
export async function recordAudit(entry: AuditEntry, db?: Db | TxClient): Promise<boolean> {
  if (db) {
    await write(entry, db);
    return true;
  }
  try {
    await write(entry, prisma);
    return true;
  } catch (error) {
    console.error(`[audit] ${entry.action} on ${entry.entityType} ${entry.entityId} was not recorded:`, error);
    const { recordErrorEvent } = await import("@/lib/error-events");
    await recordErrorEvent(error, { route: `audit:${entry.action}`, kind: "audit-write" });
    return false;
  }
}
