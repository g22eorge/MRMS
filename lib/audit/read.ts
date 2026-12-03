import { prisma } from "@/lib/prisma";

/**
 * Reading the audit record: the system record and job history as one.
 *
 * The export pages through both tables to the end, so it is as long as the
 * record is. A failed read throws; the caller turns that into an error the
 * person downloading can see, never an empty or shortened file.
 */

export type AuditSource = "system" | "job";

export type AuditRow = {
  createdAt: Date;
  source: AuditSource;
  orgId: string | null;
  actorUserId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  summary: string | null;
  beforeJson: string | null;
  afterJson: string | null;
};

const COLUMNS = ["createdAt", "source", "orgId", "actorUserId", "entityType", "entityId", "action", "summary", "beforeJson", "afterJson"] as const;

export const auditCsvHeader = COLUMNS.join(",");

function csvEscape(value: unknown) {
  const raw = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  return /[",\n\r]/.test(raw) ? `"${raw.replaceAll('"', '""')}"` : raw;
}

const line = (row: AuditRow) => COLUMNS.map((column) => csvEscape(row[column])).join(",");

type Filter = { orgId?: string; action?: string; pageSize?: number };

async function* systemRows({ orgId, action, pageSize = 1000 }: Filter): AsyncGenerator<AuditRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.systemAuditEvent.findMany({
      where: { ...(orgId ? { orgId } : {}), ...(action ? { action } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) return;
    yield page.map((event) => ({ ...event, source: "system" as const }));
    if (page.length < pageSize) return;
    cursor = page[page.length - 1].id;
  }
}

async function* jobRows({ orgId, action, pageSize = 1000 }: Filter): AsyncGenerator<AuditRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.auditLog.findMany({
      where: { ...(orgId ? { orgId } : {}), ...(action ? { action } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) return;
    yield page.map((entry) => ({
      createdAt: entry.createdAt,
      source: "job" as const,
      orgId: entry.orgId,
      actorUserId: entry.userId,
      entityType: "Job",
      // The job's number outlives the job; its id does not.
      entityId: entry.jobNumber ?? entry.jobId ?? "",
      action: entry.action,
      summary: entry.detail,
      beforeJson: null,
      afterJson: null,
    }));
    if (page.length < pageSize) return;
    cursor = page[page.length - 1].id;
  }
}

/**
 * The whole record as CSV lines (no header), a page at a time: the system
 * record newest first, then job history newest first. For one organisation
 * when `orgId` is given, otherwise for all of them.
 */
export async function* auditCsvPages(filter: Filter): AsyncGenerator<string> {
  for await (const page of systemRows(filter)) yield page.map(line).join("\n") + "\n";
  for await (const page of jobRows(filter)) yield page.map(line).join("\n") + "\n";
}

export type AuditListRow = AuditRow & { id: string };

/**
 * One screen of one organisation's record, newest first, from the part asked
 * for: the system record or job history. `actions` is every action that part
 * holds for the organisation, for a filter. A failed read throws.
 */
export async function auditPage(input: {
  orgId: string;
  source: AuditSource;
  action?: string;
  page: number;
  pageSize: number;
}): Promise<{ total: number; rows: AuditListRow[]; actions: string[] }> {
  const where = { orgId: input.orgId, ...(input.action ? { action: input.action } : {}) };
  const paging = { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], skip: (input.page - 1) * input.pageSize, take: input.pageSize };

  if (input.source === "job") {
    const [total, entries, actions] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where, ...paging }),
      prisma.auditLog.findMany({ where: { orgId: input.orgId }, select: { action: true }, distinct: ["action"], orderBy: { action: "asc" } }),
    ]);
    return {
      total,
      actions: actions.map((a) => a.action),
      rows: entries.map((entry) => ({
        id: entry.id,
        createdAt: entry.createdAt,
        source: "job" as const,
        orgId: entry.orgId,
        actorUserId: entry.userId,
        entityType: "Job",
        entityId: entry.jobNumber ?? entry.jobId ?? "",
        action: entry.action,
        summary: entry.detail,
        beforeJson: null,
        afterJson: null,
      })),
    };
  }

  const [total, events, actions] = await Promise.all([
    prisma.systemAuditEvent.count({ where }),
    prisma.systemAuditEvent.findMany({ where, ...paging }),
    prisma.systemAuditEvent.findMany({ where: { orgId: input.orgId }, select: { action: true }, distinct: ["action"], orderBy: { action: "asc" } }),
  ]);
  return { total, actions: actions.map((a) => a.action), rows: events.map((event) => ({ ...event, source: "system" as const })) };
}
