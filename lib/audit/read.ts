import { csvCell, csvDateTime, csvWords } from "@/lib/csv";
import { prisma } from "@/lib/prisma";
import { plainCode } from "@/lib/ui/plain-words";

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

type Filter = {
  orgId?: string;
  action?: string;
  /** One part of the record, as the audit page's tabs show it. Both when not given. */
  source?: AuditSource;
  pageSize?: number;
};

/** How the file is written: whose clock, and whether rows name their business. */
export type AuditCsvOptions = {
  zone?: string;
  /** Only the platform reads across businesses, so only it gets the column. */
  withBusiness?: boolean;
};

export const AUDIT_SOURCE_WORDS: Record<AuditSource, string> = {
  system: "Settings, billing and documents",
  job: "Job history",
};

function auditCsvColumns(options: AuditCsvOptions): string[] {
  return ["When", "Part of the record", ...(options.withBusiness ? ["Business"] : []), "Who", "What was done", "Record", "Record number", "Summary", "Before", "After"];
}

/** The heading line of the audit file. The caller writes the byte-order mark before it. */
export function auditCsvHeader(options: AuditCsvOptions = {}): string {
  return auditCsvColumns(options).map(csvCell).join(",");
}

const EMAIL = /[^\s@,;:()<>"']+@[^\s@,;:()<>"']+\.[A-Za-z]{2,}/g;
// Nine to fifteen digits, optionally spaced or hyphenated, standing alone: a
// phone number. A date, a time or an id with digits in it is not one.
const PHONE = /(?<![\w.:-])\+?\d(?:[\s-]?\d){8,14}(?![\w.:-])/g;
const CONTACT_KEY = /e-?mail|phone|mobile|whatsapp|\btel\b/i;

/** Text with anything shaped like an email address or a phone number taken out. */
export function withoutContactDetails(text: string): string {
  return text.replace(EMAIL, "[email removed]").replace(PHONE, "[phone removed]");
}

/** A row about a user's account: a staff or portal sign-in, not a client or a job. */
function isUserAccountRow(row: Pick<AuditRow, "entityType" | "action">): boolean {
  return /user/i.test(row.entityType) || /(^|_)USER_/.test(row.action);
}

const isUserRemoval = (action: string) => /(^|_)USER_(DELETED|REMOVED|ANONYMI[SZ]ED)$/.test(action);

function words(key: string): string {
  const text = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_.]+/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function readableValue(key: string, value: unknown, redact: boolean): string {
  if (value === null || value === undefined || value === "") return "none";
  if (redact && CONTACT_KEY.test(key)) return "[removed]";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (Array.isArray(value)) return value.length ? value.map((item) => readableValue(key, item, redact)).join(", ") : "none";
  if (typeof value === "object") {
    const parts = Object.entries(value).map(([k, v]) => `${words(k)}: ${readableValue(k, v, redact)}`);
    return parts.length ? `(${parts.join("; ")})` : "none";
  }
  // A stored code reads as words. Short capitals are left: they are
  // currencies and abbreviations (UGX, VAT), not codes.
  if (typeof value === "string" && /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(value) && (value.includes("_") || value.length >= 5)) return csvWords(value);
  const text = String(value);
  return redact ? withoutContactDetails(text) : text;
}

function parsed(json: string | null): unknown {
  if (!json) return undefined;
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

/**
 * A stored before or after record as "Name: value; Name: value", whole, so
 * the file can be read without knowing the stored shape. With `redact`,
 * contact details are left out; with `nameOnly`, everything but the name is.
 */
export function readableRecord(json: string | null, mode: { redact?: boolean; nameOnly?: boolean } = {}): string {
  const value = parsed(json);
  if (value === undefined || value === null) return "";
  const redact = Boolean(mode.redact || mode.nameOnly);
  if (typeof value !== "object" || Array.isArray(value)) return mode.nameOnly ? "" : readableValue("", value, redact);
  const entries = Object.entries(value).filter(([key]) => !mode.nameOnly || key === "name" || key === "fullName");
  return entries.map(([key, v]) => `${words(key)}: ${readableValue(key, v, redact)}`).join("; ");
}

const ID_SHAPED = /^(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{20,}|[A-Za-z0-9_-]{24,})$/;

/**
 * The number a person would know the record by: the one its before or after
 * record carries (invoiceNumber, jobNumber, reference, ...), else its id when
 * that is already such a number and not a database key.
 */
function humanNumber(row: AuditRow): string {
  for (const json of [row.afterJson, row.beforeJson]) {
    const value = parsed(json);
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    for (const [key, v] of Object.entries(value)) {
      if ((/Number$/.test(key) || key === "reference") && (typeof v === "string" || typeof v === "number") && String(v).trim()) return String(v);
    }
  }
  return ID_SHAPED.test(row.entityId) ? "" : row.entityId;
}

type Names = { users: Map<string, string>; orgs: Map<string, string> };

/**
 * The people and businesses a page of rows names. People are looked up inside
 * the business when the export is for one, exactly as its audit page does.
 */
async function namesFor(rows: AuditRow[], filter: Filter, options: AuditCsvOptions): Promise<Names> {
  const userIds = [...new Set(rows.map((row) => row.actorUserId).filter((id): id is string => Boolean(id)))];
  const orgIds = options.withBusiness ? [...new Set(rows.map((row) => row.orgId).filter((id): id is string => Boolean(id)))] : [];
  const [users, orgs] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds }, ...(filter.orgId ? { orgId: filter.orgId } : {}) }, select: { id: true, name: true } })
      : Promise.resolve([]),
    orgIds.length ? prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  return { users: new Map(users.map((u) => [u.id, u.name])), orgs: new Map(orgs.map((o) => [o.id, o.name])) };
}

/** One row as a CSV line: names for ids, words for codes, no removed user's contact details. */
function line(row: AuditRow, names: Names, options: AuditCsvOptions): string {
  const account = isUserAccountRow(row);
  const removal = account && isUserRemoval(row.action);
  const who = !row.actorUserId ? "The system" : names.users.get(row.actorUserId) ?? "Someone no longer listed";
  const business = !row.orgId ? "All businesses" : names.orgs.get(row.orgId) ?? "A business that no longer exists";
  const cells = [
    csvDateTime(row.createdAt, options.zone),
    AUDIT_SOURCE_WORDS[row.source],
    ...(options.withBusiness ? [business] : []),
    who,
    plainCode(row.action),
    plainCode(row.entityType),
    humanNumber(row),
    account && row.summary ? withoutContactDetails(row.summary) : row.summary,
    readableRecord(row.beforeJson, { redact: account, nameOnly: removal }),
    readableRecord(row.afterJson, { redact: account }),
  ];
  return cells.map(csvCell).join(",");
}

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
 * The record as CSV lines (no header), a page at a time: the system record
 * newest first, then job history newest first, or the one part `source`
 * names. For one organisation when `orgId` is given, otherwise for all of
 * them.
 */
export async function* auditCsvPages(filter: Filter, options: AuditCsvOptions = {}): AsyncGenerator<string> {
  const parts = [
    ...(filter.source !== "job" ? [systemRows(filter)] : []),
    ...(filter.source !== "system" ? [jobRows(filter)] : []),
  ];
  for (const part of parts) {
    for await (const page of part) {
      const names = await namesFor(page, filter, options);
      yield page.map((row) => line(row, names, options)).join("\r\n") + "\r\n";
    }
  }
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
      // groupBy runs as SQL. findMany with distinct read every row of the
      // log into memory to drop the repeats, on every visit (owner, 2026-12-20).
      prisma.auditLog.groupBy({ by: ["action"], where: { orgId: input.orgId }, orderBy: { action: "asc" } }),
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
    prisma.systemAuditEvent.groupBy({ by: ["action"], where: { orgId: input.orgId }, orderBy: { action: "asc" } }),
  ]);
  return { total, actions: actions.map((a) => a.action), rows: events.map((event) => ({ ...event, source: "system" as const })) };
}
