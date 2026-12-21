import type { JobStatus, LeadActivityType, LeadStatus, QuotationStatus } from "@prisma/client";

import { recordAudit } from "@/lib/audit/record";
import { invoiceDueDate, paymentTermsDaysFor } from "@/lib/finance/invoice-due";
import { CONDITION_LABELS, SOURCE_LABELS, daysPriceHolds, isPriceFresh, parseCondition, parseSource, priceAgeDays } from "@/lib/inventory/supplier-price-facts";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { leadScore, leadTemperature, OPEN_LEAD_STATUSES } from "@/lib/leads/score";
import { MAX_PER_DAY, followUpMoment, parseFollowUpDate, spreadFollowUps } from "@/lib/leads/follow-up-dates";
import { leadStatusData } from "@/lib/leads/status-change";
import { eatDateKey } from "@/lib/date-eat";
import type { Db } from "@/lib/prisma";
import { sanitizeText } from "@/lib/sanitize";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

import { documentTools } from "./documents";
import { expenseTools } from "./expenses";
import { ToolInputError, type ToolDef } from "./tools-shared";

export { ToolFileResult, ToolInputError, type ToolContext, type ToolDef } from "./tools-shared";

/**
 * The tools the Claude connector offers. Every query is scoped to the one
 * organisation the connector serves (`ctx.orgId`). All tools only read,
 * except four writers: `import_supplier_prices` (suppliers and supplier
 * prices), `set_lead_status` and `add_lead_note` (one lead's status and its
 * activity history), `set_lead_follow_ups` (follow-up dates on open leads)
 * and `record_expense` (one expense and, when paid, its
 * ledger entry; ./expenses). Nothing else is written. `list_documents` and
 * `get_document` (./documents) hand back care's documents as PDFs.
 */

const LEAD_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT", "WON", "LOST", "STALE"];
const JOB_STATUSES: JobStatus[] = [
  "RECEIVED", "DIAGNOSING", "REFERRED", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL",
  "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL", "AWAITING_APPROVAL", "IN_REPAIR",
  "READY_FOR_PICKUP", "DELIVERED", "COMPLETED", "CLOSED",
];
const CLOSED_JOB_STATUSES: JobStatus[] = ["DELIVERED", "COMPLETED", "CLOSED"];
const QUOTE_STATUSES: QuotationStatus[] = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "VOID"];
const NOTE_TYPES: LeadActivityType[] = ["NOTE", "CALL", "EMAIL", "MEETING"];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_IMPORT_ROWS = 2000;

function limitOf(args: Record<string, unknown>, fallback = 50, max = 200): number {
  const n = Number(args.limit ?? fallback);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

function text(args: Record<string, unknown>, key: string, max = 200): string | undefined {
  const v = args[key];
  if (v == null || v === "") return undefined;
  if (typeof v !== "string") throw new ToolInputError(`${key} must be text`);
  return v.trim().slice(0, max) || undefined;
}

function oneOf<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const v = text(args, key, 60);
  if (v === undefined) return undefined;
  const up = v.toUpperCase() as T;
  if (!allowed.includes(up)) throw new ToolInputError(`${key} must be one of ${allowed.join(", ")}`);
  return up;
}

const clip = (s: string | null | undefined, n = 400) => (s && s.length > n ? `${s.slice(0, n)}...` : s ?? null);
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

const listLeads: ToolDef = {
  name: "list_leads",
  description:
    "List leads, newest activity first, with interest (Hot, Warm, Cold), follow up date, owner, notes and the last recorded activity. Use status OPEN for every lead still being worked.",
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: ["OPEN", ...LEAD_STATUSES] },
      follow_up_due: { type: "boolean", description: "Only leads whose follow up date is today or earlier." },
      limit: { type: "integer", minimum: 1, maximum: 200 },
    },
  },
  readOnly: true,
  async run(args, { orgId, db, now = new Date() }) {
    const status = oneOf(args, "status", ["OPEN", ...LEAD_STATUSES] as const);
    const statusWhere = !status ? {} : status === "OPEN" ? { status: { in: OPEN_LEAD_STATUSES } } : { status };
    const endOfToday = new Date(now.getTime() + DAY_MS);
    const leads = await db.lead.findMany({
      where: { orgId, ...statusWhere, ...(args.follow_up_due ? { followUpAt: { lt: endOfToday } } : {}) },
      orderBy: { updatedAt: "desc" },
      take: limitOf(args),
      include: {
        assignedTo: { select: { name: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 1, select: { type: true, note: true, createdAt: true } },
      },
    });
    return leads.map((l) => {
      const last = l.activities[0];
      const score = leadScore(
        { status: l.status, estimatedValue: l.estimatedValue, lastTouchAt: last?.createdAt ?? l.createdAt, followUpAt: l.followUpAt },
        now,
      );
      return {
        id: l.id,
        name: l.fullName,
        organisation: l.organization,
        phone: l.phone,
        email: l.email,
        interest: l.interest,
        source: l.source,
        status: l.status,
        temperature: leadTemperature(score),
        estimatedValueUgx: l.estimatedValue,
        followUpOn: day(l.followUpAt),
        owner: l.assignedTo?.name ?? null,
        notes: clip(l.notes),
        lastActivity: last ? { type: last.type, note: clip(last.note, 300), on: day(last.createdAt) } : null,
        createdOn: day(l.createdAt),
      };
    });
  },
};

const getLead: ToolDef = {
  name: "get_lead",
  description: "One lead in full: details, every recorded activity (newest first, up to 50) and its quotations.",
  inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  readOnly: true,
  async run(args, { orgId, db }) {
    const id = text(args, "id", 60);
    if (!id) throw new ToolInputError("id is required");
    const l = await db.lead.findFirst({
      where: { id, orgId },
      include: {
        assignedTo: { select: { name: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 50, include: { user: { select: { name: true } } } },
        quotations: { select: { quoteNumber: true, status: true, totalAmount: true, currency: true, issueDate: true } },
      },
    });
    if (!l) return { found: false };
    return {
      found: true,
      id: l.id,
      name: l.fullName,
      organisation: l.organization,
      phone: l.phone,
      email: l.email,
      interest: l.interest,
      source: l.source,
      status: l.status,
      estimatedValueUgx: l.estimatedValue,
      followUpOn: day(l.followUpAt),
      owner: l.assignedTo?.name ?? null,
      notes: l.notes,
      lostReason: l.lostReason,
      createdOn: day(l.createdAt),
      activities: l.activities.map((a) => ({ type: a.type, note: a.note, by: a.user?.name ?? null, on: day(a.createdAt) })),
      quotations: l.quotations.map((q) => ({ ...q, issueDate: day(q.issueDate) })),
    };
  },
};

const listJobs: ToolDef = {
  name: "list_jobs",
  description:
    "List repair jobs. By default only open jobs (not delivered, completed or closed), oldest first, with device, fault, client, quote and payment state.",
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: JOB_STATUSES },
      include_closed: { type: "boolean" },
      limit: { type: "integer", minimum: 1, maximum: 200 },
    },
  },
  readOnly: true,
  async run(args, { orgId, db, now = new Date() }) {
    const status = oneOf(args, "status", JOB_STATUSES);
    const jobs = await db.job.findMany({
      where: { orgId, ...(status ? { status } : args.include_closed ? {} : { status: { notIn: CLOSED_JOB_STATUSES } }) },
      orderBy: { receivedAt: "asc" },
      take: limitOf(args),
      select: {
        id: true, jobNumber: true, status: true, deviceType: true, brand: true, model: true, issueDescription: true,
        statusNote: true, receivedAt: true, quotedAmount: true, clientApproved: true, clientBill: true, clientPaid: true,
        completedAt: true, updatedAt: true, client: { select: { fullName: true, phone: true } },
      },
    });
    return jobs.map((j) => ({
      id: j.id,
      jobNumber: j.jobNumber,
      status: j.status,
      deviceType: j.deviceType,
      device: shownDeviceName(j.brand, j.model) || null,
      fault: clip(j.issueDescription, 300),
      statusNote: clip(j.statusNote, 200),
      client: j.client?.fullName ?? null,
      clientPhone: j.client?.phone ?? null,
      receivedOn: day(j.receivedAt),
      daysOpen: Math.floor((now.getTime() - j.receivedAt.getTime()) / DAY_MS),
      quotedUgx: j.quotedAmount,
      clientApproved: j.clientApproved,
      billUgx: j.clientBill,
      clientPaid: j.clientPaid,
      lastUpdatedOn: day(j.updatedAt),
    }));
  },
};

const listQuotations: ToolDef = {
  name: "list_quotations",
  description: "List quotations, newest first, with customer, total, status and validity.",
  inputSchema: {
    type: "object",
    properties: { status: { type: "string", enum: QUOTE_STATUSES }, limit: { type: "integer", minimum: 1, maximum: 200 } },
  },
  readOnly: true,
  async run(args, { orgId, db }) {
    const status = oneOf(args, "status", QUOTE_STATUSES);
    const quotes = await db.quotation.findMany({
      where: { orgId, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
      take: limitOf(args),
      select: {
        quoteNumber: true, status: true, customerName: true, totalAmount: true, currency: true, issueDate: true,
        validUntil: true, sentAt: true, client: { select: { fullName: true } }, lead: { select: { fullName: true, organization: true } },
      },
    });
    return quotes.map((q) => ({
      quoteNumber: q.quoteNumber,
      status: q.status,
      customer: q.customerName ?? q.client?.fullName ?? q.lead?.organization ?? q.lead?.fullName ?? null,
      total: q.totalAmount,
      currency: q.currency,
      issuedOn: day(q.issueDate),
      validUntil: day(q.validUntil),
      sentOn: day(q.sentAt),
    }));
  },
};

const listUnpaidInvoices: ToolDef = {
  name: "list_unpaid_invoices",
  description: "Issued invoices with a balance still owed, oldest due first. overdue_only keeps those past their due date.",
  inputSchema: {
    type: "object",
    properties: { overdue_only: { type: "boolean" }, limit: { type: "integer", minimum: 1, maximum: 200 } },
  },
  readOnly: true,
  async run(args, { orgId, db, now = new Date() }) {
    // Due and overdue by the one rule (lib/finance/invoice-due.ts): an invoice
    // with no due date is due the business's days to pay after issue, and is
    // overdue a full day after that, as on the dashboard and the invoices list.
    // Reading only typed-in due dates left most overdue invoices out.
    const [invoices, termsDays] = await Promise.all([
      db.invoice.findMany({
        where: { orgId, status: "ISSUED" },
        orderBy: { issuedAt: "asc" },
        take: 500,
        select: {
          invoiceNumber: true, customerName: true, totalAmount: true, paidAmount: true, currency: true, dueDate: true,
          issuedAt: true, client: { select: { fullName: true, phone: true } },
        },
      }),
      paymentTermsDaysFor(orgId),
    ]);
    return invoices
      .filter((i) => (i.totalAmount ?? 0) - (i.paidAmount ?? 0) > 0.005)
      .map((i) => {
        const due = invoiceDueDate(i, termsDays);
        return { i, due, daysOverdue: Math.max(0, Math.floor((now.getTime() - due.getTime()) / DAY_MS)) };
      })
      .filter(({ daysOverdue }) => !args.overdue_only || daysOverdue >= 1)
      .sort((a, b) => a.due.getTime() - b.due.getTime())
      .slice(0, limitOf(args))
      .map(({ i, due, daysOverdue }) => ({
        invoiceNumber: i.invoiceNumber,
        customer: i.customerName ?? i.client?.fullName ?? null,
        phone: i.client?.phone ?? null,
        total: i.totalAmount,
        paid: i.paidAmount,
        balance: Math.round(((i.totalAmount ?? 0) - (i.paidAmount ?? 0)) * 100) / 100,
        currency: i.currency,
        issuedOn: day(i.issuedAt),
        dueOn: day(due),
        daysOverdue,
      }));
  },
};

const searchStock: ToolDef = {
  name: "search_stock",
  description:
    "Search Eagle's own stock (machines, parts and accessories) by words in the name, SKU, brand, category or description. low_stock_only lists items at or below their reorder level.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      low_stock_only: { type: "boolean" },
      in_stock_only: { type: "boolean" },
      limit: { type: "integer", minimum: 1, maximum: 200 },
    },
  },
  readOnly: true,
  async run(args, { orgId, db }) {
    const words = (text(args, "query") ?? "").split(/\s+/).filter(Boolean).slice(0, 6);
    const fields = ["name", "sku", "manufacturer", "category", "description", "shortDescription"] as const;
    const parts = await db.part.findMany({
      where: {
        orgId,
        isActive: true,
        ...(args.in_stock_only ? { qtyOnHand: { gt: 0 } } : {}),
        AND: words.map((w) => ({ OR: fields.map((f) => ({ [f]: { contains: w, mode: "insensitive" as const } })) })),
      },
      orderBy: { name: "asc" },
      take: args.low_stock_only ? 1000 : limitOf(args),
      select: {
        sku: true, name: true, manufacturer: true, category: true, shortDescription: true, description: true,
        qtyOnHand: true, qtyReserved: true, reorderLevel: true, sellingPrice: true, unitCost: true,
      },
    });
    return parts
      .filter((p) => !args.low_stock_only || Number(p.qtyOnHand) <= p.reorderLevel)
      .slice(0, limitOf(args))
      .map((p) => ({
        sku: p.sku,
        name: p.name,
        brand: p.manufacturer,
        category: p.category,
        description: clip(p.shortDescription ?? p.description, 300),
        onHand: p.qtyOnHand,
        reserved: p.qtyReserved,
        available: Number(p.qtyOnHand) - p.qtyReserved,
        reorderLevel: p.reorderLevel,
        sellingPriceUgx: p.sellingPrice,
        costUgx: p.unitCost,
      }));
  },
};

const searchSupplierPrices: ToolDef = {
  name: "search_supplier_prices",
  description:
    "Search current supplier prices (Redington, resellers on WhatsApp, neighbour shops and others) by words in the description, specs or SKU. Each price shows its supplier and phone, condition, specs, how it came in, and its age. A WhatsApp or phone price older than 7 days, or a list price older than 30 days, is marked unconfirmed. Always confirm availability with the supplier before quoting.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      supplier: { type: "string", description: "Part of a supplier's name." },
      condition: { type: "string", enum: ["new", "refurbished", "uk_used", "used"] },
      limit: { type: "integer", minimum: 1, maximum: 200 },
    },
  },
  readOnly: true,
  async run(args, { orgId, db, now = new Date() }) {
    const condition = parseCondition(args.condition);
    const words = (text(args, "query") ?? "").split(/\s+/).filter(Boolean).slice(0, 6);
    const supplierName = text(args, "supplier", 100);
    const suppliers = await db.supplier.findMany({
      where: { orgId, ...(supplierName ? { name: { contains: supplierName, mode: "insensitive" } } : {}) },
      select: { id: true, name: true, phone: true },
    });
    if (suppliers.length === 0) return [];
    const names = new Map(suppliers.map((s) => [s.id, s.name]));
    const phones = new Map(suppliers.map((s) => [s.id, s.phone]));
    const prices = await db.supplierPrice.findMany({
      where: {
        orgId,
        supplierId: { in: [...names.keys()] },
        OR: [{ validTo: null }, { validTo: { gte: now } }],
        ...(condition ? { condition } : {}),
        AND: words.map((w) => ({
          OR: [
            { description: { contains: w, mode: "insensitive" as const } },
            { specs: { contains: w, mode: "insensitive" as const } },
            { sku: { contains: w, mode: "insensitive" as const } },
          ],
        })),
      },
      orderBy: [{ validFrom: "desc" }, { unitCost: "asc" }],
      take: limitOf(args),
    });
    return prices.map((p) => {
      const ageDays = priceAgeDays(p.validFrom, now);
      return {
        supplier: names.get(p.supplierId) ?? null,
        supplierPhone: phones.get(p.supplierId) ?? null,
        sku: p.sku,
        description: p.description,
        specs: p.specs,
        condition: p.condition ? CONDITION_LABELS[p.condition] : null,
        cameBy: p.source ? SOURCE_LABELS[p.source] : null,
        sourceNote: p.sourceNote,
        unitCost: p.unitCost,
        currency: p.currency,
        unitCostUgx: p.currency === "UGX" ? p.unitCost : p.exchangeRateToBase ? Math.round(p.unitCost * p.exchangeRateToBase) : null,
        minQuantity: p.minQuantity,
        priceDate: day(p.validFrom),
        ageDays,
        holdsForDays: daysPriceHolds(p.source),
        confirmed: isPriceFresh(p, now),
      };
    });
  },
};

const listSuppliers: ToolDef = {
  name: "list_suppliers",
  description: "List active suppliers with their contact details and how many current prices each has.",
  inputSchema: { type: "object", properties: {} },
  readOnly: true,
  async run(_args, { orgId, db }) {
    const suppliers = await db.supplier.findMany({
      where: { orgId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, contactName: true, email: true, phone: true },
    });
    const counts = await db.supplierPrice.groupBy({
      by: ["supplierId"],
      where: { orgId, validTo: null },
      _count: { _all: true },
    });
    const byId = new Map(counts.map((c) => [c.supplierId, c._count._all]));
    return suppliers.map(({ id, ...s }) => ({ ...s, currentPrices: byId.get(id) ?? 0 }));
  },
};

/**
 * A lead activity needs a person. The connector acts for the business, so
 * what it writes is recorded under the org's first active administrator and
 * every note says it came through Claude.
 */
async function connectorActor(db: Db, orgId: string): Promise<{ id: string; name: string | null }> {
  const admin = await db.user.findFirst({
    where: { orgId, role: "ADMIN", ...CAN_BE_GIVEN_WORK },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  if (!admin) throw new ToolInputError("The care system has no active administrator to record this under.");
  return admin;
}

const viaClaude = (note: string) => `${note} (via Claude)`;

const setLeadStatus: ToolDef = {
  name: "set_lead_status",
  description:
    "Set one lead's status, for example CONTACTED after a follow up was sent. Adds a status change to the lead's history with the note given. WON, LOST and STALE close the lead the same way the sales page does; lost_reason is kept only for LOST. Changes nothing else on the lead.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", description: "The lead's id, from list_leads or get_lead." },
      status: { type: "string", enum: LEAD_STATUSES },
      note: { type: "string", description: "What happened, for the lead's history. Defaults to 'Status changed to <status>'." },
      lost_reason: { type: "string", description: "Only for LOST, for example Price, Competitor, No Budget, Timing." },
    },
    required: ["id", "status"],
  },
  readOnly: false,
  async run(args, { orgId, db }) {
    const id = text(args, "id", 60);
    if (!id) throw new ToolInputError("id is required");
    const status = oneOf(args, "status", LEAD_STATUSES);
    if (!status) throw new ToolInputError(`status is required: one of ${LEAD_STATUSES.join(", ")}`);
    const noteText = text(args, "note", 1000);
    const lostReason = text(args, "lost_reason", 200);

    const lead = await db.lead.findFirst({ where: { id, orgId }, select: { id: true, fullName: true, status: true } });
    if (!lead) throw new ToolInputError("No lead with that id.");
    const actor = await connectorActor(db, orgId);
    const note = viaClaude(sanitizeText(noteText ?? `Status changed to ${status}`));

    await db.$transaction(async (tx) => {
      await tx.lead.updateMany({
        where: { id, orgId },
        data: { status, ...leadStatusData(lead.status, status, lostReason ? sanitizeText(lostReason) : null) },
      });
      await tx.leadActivity.create({ data: { leadId: id, userId: actor.id, type: "STATUS_CHANGE", note } });
    });

    await recordAudit({
      orgId,
      actorUserId: actor.id,
      entityType: "Lead",
      entityId: id,
      action: "CLAUDE_LEAD_STATUS",
      summary: `Claude connector set ${lead.fullName} from ${lead.status} to ${status}.`,
      before: { status: lead.status },
      after: { status, note, lostReason: lostReason ?? null },
    }).catch(() => false);

    return { id, name: lead.fullName, previousStatus: lead.status, status, note, recordedUnder: actor.name };
  },
};

const addLeadNote: ToolDef = {
  name: "add_lead_note",
  description:
    "Add a note to one lead's history, for example 'Follow up email sent 19 Dec'. type says what it records: NOTE (default), CALL, EMAIL or MEETING. Does not change the lead's status or details.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", description: "The lead's id, from list_leads or get_lead." },
      note: { type: "string" },
      type: { type: "string", enum: NOTE_TYPES },
    },
    required: ["id", "note"],
  },
  readOnly: false,
  async run(args, { orgId, db }) {
    const id = text(args, "id", 60);
    if (!id) throw new ToolInputError("id is required");
    const noteText = text(args, "note", 2000);
    if (!noteText) throw new ToolInputError("note is required");
    const type = oneOf(args, "type", NOTE_TYPES) ?? "NOTE";

    const lead = await db.lead.findFirst({ where: { id, orgId }, select: { id: true, fullName: true } });
    if (!lead) throw new ToolInputError("No lead with that id.");
    const actor = await connectorActor(db, orgId);
    const note = viaClaude(sanitizeText(noteText));

    await db.leadActivity.create({ data: { leadId: id, userId: actor.id, type, note } });

    await recordAudit({
      orgId,
      actorUserId: actor.id,
      entityType: "Lead",
      entityId: id,
      action: "CLAUDE_LEAD_NOTE",
      summary: `Claude connector added a ${type.toLowerCase()} to ${lead.fullName}.`,
      after: { type, note },
    }).catch(() => false);

    return { id, name: lead.fullName, type, note, recordedUnder: actor.name };
  },
};

const MAX_FOLLOW_UPS = 500;

const setLeadFollowUps: ToolDef = {
  name: "set_lead_follow_ups",
  description:
    "Set follow up dates on open leads, many at once. Either give items, each a lead id and its date (YYYY-MM-DD), or give ids with start (YYYY-MM-DD) and per_day to spread them over working days in the order given, skipping Sundays and Uganda's fixed public holidays. Won and lost leads, unknown ids and past dates are skipped and listed. Adds a note to each lead's history. Changes nothing else on the lead.",
  inputSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        maxItems: MAX_FOLLOW_UPS,
        items: { type: "object", properties: { id: { type: "string" }, date: { type: "string" } }, required: ["id", "date"] },
      },
      ids: { type: "array", maxItems: MAX_FOLLOW_UPS, items: { type: "string" }, description: "Leads to spread, first called first." },
      start: { type: "string", description: "With ids: the first day, YYYY-MM-DD. Moves to the next working day if needed." },
      per_day: { type: "integer", minimum: 1, maximum: MAX_PER_DAY, description: "With ids: leads per working day." },
    },
  },
  readOnly: false,
  async run(args, { orgId, db, now = new Date() }) {
    const today = eatDateKey(now);
    let wanted: Array<{ id: string; day: string | null }>;
    if (Array.isArray(args.items)) {
      if (args.ids !== undefined) throw new ToolInputError("Give items or ids, not both.");
      wanted = args.items.map((item) => {
        if (!item || typeof item !== "object") throw new ToolInputError("Each item needs an id and a date.");
        const { id, date } = item as Record<string, unknown>;
        if (typeof id !== "string" || !id.trim() || typeof date !== "string") throw new ToolInputError("Each item needs an id and a date.");
        return { id: id.trim(), day: parseFollowUpDate(date) };
      });
    } else if (Array.isArray(args.ids)) {
      const ids = args.ids.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean);
      const start = parseFollowUpDate(text(args, "start", 20) ?? "");
      if (!start) throw new ToolInputError("start is required with ids, as YYYY-MM-DD.");
      if (start < today) throw new ToolInputError("start has passed.");
      const perDay = Number(args.per_day);
      if (!Number.isInteger(perDay) || perDay < 1 || perDay > MAX_PER_DAY) throw new ToolInputError(`per_day must be 1 to ${MAX_PER_DAY}.`);
      wanted = spreadFollowUps([...new Set(ids)], start, perDay);
    } else {
      throw new ToolInputError("Give items (id and date) or ids with start and per_day.");
    }
    if (wanted.length === 0) throw new ToolInputError("No leads given.");
    if (wanted.length > MAX_FOLLOW_UPS) throw new ToolInputError(`Up to ${MAX_FOLLOW_UPS} leads at a time.`);

    const leads = await db.lead.findMany({
      where: { orgId, id: { in: wanted.map((w) => w.id) } },
      select: { id: true, fullName: true, status: true },
    });
    const byId = new Map(leads.map((l) => [l.id, l]));
    const skipped: Array<{ id: string; reason: string }> = [];
    const seen = new Set<string>();
    const plan: Array<{ id: string; name: string; day: string }> = [];
    for (const w of wanted) {
      const lead = byId.get(w.id);
      if (!lead) skipped.push({ id: w.id, reason: "No lead with that id." });
      else if (seen.has(w.id)) skipped.push({ id: w.id, reason: "Given twice." });
      else if (lead.status === "WON" || lead.status === "LOST") skipped.push({ id: w.id, reason: `The lead is ${lead.status}.` });
      else if (!w.day) skipped.push({ id: w.id, reason: "The date is not a date." });
      else if (w.day < today) skipped.push({ id: w.id, reason: "The date has passed." });
      else plan.push({ id: w.id, name: lead.fullName, day: w.day });
      seen.add(w.id);
    }

    if (plan.length > 0) {
      const actor = await connectorActor(db, orgId);
      await db.$transaction(async (tx) => {
        for (const p of plan) {
          await tx.lead.updateMany({ where: { id: p.id, orgId }, data: { followUpAt: followUpMoment(p.day) } });
          await tx.leadActivity.create({
            data: { leadId: p.id, userId: actor.id, type: "NOTE", note: viaClaude(`Follow-up set for ${p.day}`) },
          });
        }
      });
      await recordAudit({
        orgId,
        actorUserId: actor.id,
        entityType: "Lead",
        entityId: "follow-ups",
        action: "CLAUDE_LEAD_FOLLOW_UPS",
        summary: `Claude connector set follow-up dates on ${plan.length} lead${plan.length === 1 ? "" : "s"}.`,
        after: plan.map(({ id, day }) => ({ id, day })),
      }).catch(() => false);
    }

    return { set: plan.map(({ id, name, day }) => ({ id, name, followUpOn: day })), skipped };
  },
};

export type PriceRow = {
  description: string;
  sku: string | null;
  unitCost: number;
  condition: ReturnType<typeof parseCondition>;
  specs: string | null;
};

/** Checks and cleans the rows of a price list. Throws ToolInputError on bad input. */
export function parsePriceRows(items: unknown): PriceRow[] {
  if (!Array.isArray(items) || items.length === 0) throw new ToolInputError("items must be a non-empty list");
  if (items.length > MAX_IMPORT_ROWS) throw new ToolInputError(`at most ${MAX_IMPORT_ROWS} items per import`);
  return items.map((raw, i) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const description = typeof row.description === "string" ? row.description.trim().slice(0, 500) : "";
    if (!description) throw new ToolInputError(`item ${i + 1} has no description`);
    const sku = typeof row.sku === "string" && row.sku.trim() ? row.sku.trim().slice(0, 100) : null;
    const unitCost = Number(row.unit_cost);
    if (!Number.isFinite(unitCost) || unitCost <= 0) throw new ToolInputError(`item ${i + 1} has no valid unit_cost`);
    const specs = typeof row.specs === "string" && row.specs.trim() ? row.specs.trim().slice(0, 500) : null;
    return { description, sku, unitCost: Math.round(unitCost * 100) / 100, condition: parseCondition(row.condition), specs };
  });
}

const importSupplierPrices: ToolDef = {
  name: "import_supplier_prices",
  description:
    "Load a supplier's price list or prices sent by WhatsApp (for example a Redington Excel list, a reseller's iPhone prices or a neighbour shop's prices) into supplier prices. Give each item's condition and specs when the supplier states them, and channel for how the prices came in. Creates the supplier if it does not exist. Earlier open prices from the same supplier for the same SKU, or the same description when there is no SKU, are closed the day before valid_from. Prices in a currency other than UGX need exchange_rate_to_ugx. Writes nothing but suppliers and supplier prices.",
  inputSchema: {
    type: "object",
    properties: {
      supplier_name: { type: "string" },
      source: { type: "string", description: "Where the prices came from, for example the email subject, file name, or 'WhatsApp from Musa'." },
      channel: { type: "string", enum: ["price_list", "whatsapp", "email", "phone", "other"], description: "How the prices came in. WhatsApp and phone prices count as fresh for 7 days, others for 30." },
      supplier_phone: { type: "string", description: "The supplier's phone, saved only when the supplier is new." },
      valid_from: { type: "string", description: "Date of the price list, YYYY-MM-DD. Defaults to today." },
      currency: { type: "string", description: "UGX (default) or USD." },
      exchange_rate_to_ugx: { type: "number", description: "UGX per 1 unit of currency. Required when currency is not UGX." },
      items: {
        type: "array",
        maxItems: MAX_IMPORT_ROWS,
        items: {
          type: "object",
          properties: {
            description: { type: "string" },
            sku: { type: "string" },
            unit_cost: { type: "number" },
            condition: { type: "string", enum: ["new", "refurbished", "uk_used", "used"] },
            specs: { type: "string" },
          },
          required: ["description", "unit_cost"],
        },
      },
    },
    required: ["supplier_name", "items"],
  },
  readOnly: false,
  async run(args, { orgId, db, now = new Date() }) {
    const supplierName = text(args, "supplier_name", 120);
    if (!supplierName) throw new ToolInputError("supplier_name is required");
    const source = text(args, "source", 200) ?? null;
    const channel = parseSource(args.channel);
    const supplierPhone = text(args, "supplier_phone", 60) ?? null;
    const currency = (text(args, "currency", 3) ?? "UGX").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new ToolInputError("currency must be a three letter code");
    let rate: number | null = null;
    if (currency !== "UGX") {
      rate = Number(args.exchange_rate_to_ugx);
      if (!Number.isFinite(rate) || rate <= 0) throw new ToolInputError("exchange_rate_to_ugx is required for prices not in UGX");
    }
    const fromText = text(args, "valid_from", 10);
    const validFrom = fromText ? new Date(`${fromText}T00:00:00Z`) : new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(validFrom.getTime())) throw new ToolInputError("valid_from must be YYYY-MM-DD");
    const rows = parsePriceRows(args.items);

    const result = await db.$transaction(async (tx) => {
      let supplier = await tx.supplier.findFirst({
        where: { orgId, name: { equals: supplierName, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      const created = !supplier;
      if (!supplier) {
        supplier = await tx.supplier.create({
          data: { orgId, name: supplierName, phone: supplierPhone, notes: "Added by the Claude connector from a supplier price list." },
          select: { id: true, name: true },
        });
      }
      const skus = [...new Set(rows.map((r) => r.sku).filter((s): s is string => !!s))];
      const descriptions = [...new Set(rows.filter((r) => !r.sku).map((r) => r.description))];
      const closed = await tx.supplierPrice.updateMany({
        where: {
          orgId,
          supplierId: supplier.id,
          validTo: null,
          validFrom: { lt: validFrom },
          OR: [...(skus.length ? [{ sku: { in: skus } }] : []), ...(descriptions.length ? [{ sku: null, description: { in: descriptions } }] : [])],
        },
        data: { validTo: new Date(validFrom.getTime() - 1000) },
      });
      const added = await tx.supplierPrice.createMany({
        data: rows.map((r) => ({
          orgId,
          supplierId: supplier.id,
          sku: r.sku,
          description: r.description,
          unitCost: r.unitCost,
          currency,
          exchangeRateToBase: rate,
          validFrom,
          condition: r.condition,
          specs: r.specs,
          source: channel,
          sourceNote: source,
        })),
      });
      return { supplier, created, closed: closed.count, added: added.count };
    }, { timeout: 30_000 });

    await recordAudit({
      orgId,
      entityType: "SupplierPrice",
      entityId: result.supplier.id,
      action: "CLAUDE_PRICE_IMPORT",
      summary: `Claude connector loaded ${result.added} prices for ${result.supplier.name}${source ? ` from ${source}` : ""}; closed ${result.closed} older prices.`,
      after: { supplier: result.supplier.name, added: result.added, closed: result.closed, validFrom: day(validFrom), currency, source },
    });

    return {
      supplier: result.supplier.name,
      supplierCreated: result.created,
      pricesAdded: result.added,
      olderPricesClosed: result.closed,
      priceDate: day(validFrom),
      currency,
    };
  },
};

export const TOOLS: ToolDef[] = [
  listLeads,
  getLead,
  listJobs,
  listQuotations,
  listUnpaidInvoices,
  searchStock,
  searchSupplierPrices,
  listSuppliers,
  importSupplierPrices,
  setLeadStatus,
  addLeadNote,
  setLeadFollowUps,
  ...documentTools(connectorActor),
  ...expenseTools(connectorActor),
];

export function findTool(name: unknown): ToolDef | undefined {
  return TOOLS.find((t) => t.name === name);
}
