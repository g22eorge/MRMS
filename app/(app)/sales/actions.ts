"use server";

import { findLineBelowMinimum } from "@/lib/commercial/price-floor";
import { acceptQuotation } from "@/lib/sales/quotation-acceptance";

import { revalidatePath } from "next/cache";

import { findRecentDuplicate } from "@/lib/dedup";
import { redirect } from "next/navigation";
import { z } from "zod";
import { LeadActivityType, LeadSource, LeadStatus, QuotationStatus } from "@prisma/client";

import { computeLinesVat } from "@/lib/commercial/vat";
import { normalizeCurrency, roundMoney } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { notifyLeadStatus, notifyQuotationStatus } from "@/lib/notifications";
import { branchForNewRecord, branchLimit, branchWhere } from "@/lib/branches/scope";
import { assigneeBranch, branchMoveNote } from "@/lib/leads/assignee-branch";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { quotationApprovalRefusal, renewedQuotation } from "@/lib/sales/quotation-expiry";
import { loadOrgZone } from "@/lib/org-zone";
import { recordAudit } from "@/lib/audit/record";

import { flash } from "@/lib/flash";
import { mapColumns } from "@/lib/import/csv";
import { LEAD_COLUMNS, planLeadImport } from "@/lib/import/leads";
import { MAX_PER_DAY, followUpMoment, spreadFollowUps } from "@/lib/leads/follow-up-dates";
import { eatDateKey, formatEATDate } from "@/lib/date-eat";
import { readCsvUpload } from "@/lib/import/upload";
import type { ImportResult } from "@/app/(app)/settings/data/actions";
import { leadScopeWhere } from "@/lib/leads/access";
import { planNameTidy, tidyLeadNames } from "@/lib/leads/tidy";
import { tidyClientNames } from "@/lib/names/tidy";
import { leadAssigneeWhere } from "@/lib/leads/assignees";
import { leadStatusData } from "@/lib/leads/status-change";
const createLeadSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(3),
  // A lead's address becomes a client's address on conversion, so it has to
  // clear the same bar the client forms apply.
  email: z.string().email("Enter a valid email address, or leave it blank").optional().or(z.literal("")),
  organization: z.string().optional(),
  interest: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
  assignedToId: z.string().optional(),
  estimatedValue: z.coerce.number().optional(),
  followUpAt: z.string().optional(),
});

const updateLeadDetailsSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(3),
  email: z.string().email("Enter a valid email address, or leave it blank").optional().or(z.literal("")),
  organization: z.string().optional(),
  interest: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
  estimatedValue: z.coerce.number().optional(),
  followUpAt: z.string().optional(),
  assignedToId: z.string().optional(),
});

export async function createLead(data: {
  fullName: string;
  phone: string;
  email?: string;
  organization?: string;
  interest?: string;
  source?: string;
  notes?: string;
  assignedToId?: string;
  estimatedValue?: number;
  followUpAt?: string;
}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createLeads(user)) {
    throw new Error("Unauthorized");
  }

  const parsed = createLeadSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  if (parsed.data.assignedToId) {
    // Never someone removed or archived, whatever the form offered.
    const assignee = await prisma.user.findFirst({ where: { id: parsed.data.assignedToId, ...leadAssigneeWhere(orgId) }, select: { id: true } });
    if (!assignee) throw new Error("Assigned user not found");
  }

  // The same lead arriving twice is a double submission, not two customers.
  // A minute is generous next to the 10s default, but re-keying the identical
  // name and number for a second real person inside one minute does not happen,
  // whereas a stalled request being retried does.
  const phone = sanitizeText(parsed.data.phone);
  const { fullName, organization } = tidyLeadNames({
    fullName: sanitizeText(parsed.data.fullName),
    organization: sanitizeOptionalText(parsed.data.organization),
  });
  const dup = await findRecentDuplicate(
    prisma.lead,
    { orgId, phone, fullName, createdById: user.id },
    { windowMs: 60_000 },
  ).catch(() => null);
  if (dup) {
    // Same shape as a fresh create, so no caller has to know which path ran.
    revalidatePath("/sales");
    return dup;
  }

  // A lead given to someone on another branch starts on theirs (finding 87).
  const branchId = (await assigneeBranch(prisma, orgId, parsed.data.assignedToId)) ?? (await branchForNewRecord(prisma, orgId, user));
  const lead = await prisma.lead.create({
    data: {
      fullName,
      orgId,
      branchId,
      phone,
      email: sanitizeOptionalText(parsed.data.email),
      organization,
      interest: sanitizeOptionalText(parsed.data.interest),
      source: (parsed.data.source as Parameters<typeof prisma.lead.create>[0]["data"]["source"]) ?? "WALK_IN",
      notes: sanitizeOptionalText(parsed.data.notes),
      assignedToId: parsed.data.assignedToId || null,
      estimatedValue: parsed.data.estimatedValue ?? null,
      followUpAt: parsed.data.followUpAt ? new Date(parsed.data.followUpAt) : null,
      createdById: user.id,
    },
  });

  await prisma.leadActivity.create({
    data: {
      leadId: lead.id,
      userId: user.id,
      type: "NOTE",
      note: "Lead created",
    },
  });

  revalidatePath("/sales");
  return lead;
}

export async function updateLeadStatus(leadId: string, status: LeadStatus, note?: string, lostReason?: string) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createLeads(user)) {
    throw new Error("Unauthorized");
  }

  const leadAccessWhere = {
    id: leadId,
    orgId,
    ...leadScopeWhere(user, !can.viewAllSales(user)),
  };

  const existing = await prisma.lead.findFirst({ where: leadAccessWhere, select: { status: true, fullName: true } });
  if (!existing) throw new Error("Lead not found");

  await prisma.lead.updateMany({
    where: leadAccessWhere,
    data: {
      status,
      ...leadStatusData(existing.status, status, lostReason ? sanitizeText(lostReason) : null),
    },
  });

  await prisma.leadActivity.create({
    data: {
      leadId,
      userId: user.id,
      type: "STATUS_CHANGE",
      note: note ? sanitizeText(note) : `Status changed to ${status}`,
    },
  });

  revalidatePath(`/sales/leads/${leadId}`);
  revalidatePath("/sales");
  if (status === "WON" || status === "LOST") {
    notifyLeadStatus({
      orgId,
      leadTitle: existing.fullName,
      status,
      actorName: user.name ?? user.email ?? "Unknown",
    }).catch(() => {});
  }
}

export async function updateLeadDetails(
  leadId: string,
  data: {
    fullName: string;
    phone: string;
    email?: string;
    organization?: string;
    interest?: string;
    source?: string;
    notes?: string;
    estimatedValue?: number;
    followUpAt?: string;
    assignedToId?: string;
  },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createLeads(user)) {
    throw new Error("Unauthorized");
  }

  const parsed = updateLeadDetailsSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }

  const leadAccessWhere = {
    id: leadId,
    orgId,
    ...leadScopeWhere(user, !can.viewAllSales(user)),
  };

  const existing = await prisma.lead.findFirst({ where: leadAccessWhere, select: { id: true, assignedToId: true, branchId: true } });
  if (!existing) throw new Error("Lead not found");

  // A lead may keep the person it already has. Giving it to someone new
  // needs a person who can take it: never someone removed or archived.
  if (parsed.data.assignedToId && parsed.data.assignedToId !== existing.assignedToId) {
    const assignee = await prisma.user.findFirst({ where: { id: parsed.data.assignedToId, ...leadAssigneeWhere(orgId) }, select: { id: true } });
    if (!assignee) throw new Error("Assigned user not found");
  }
  // Given to someone limited to another branch: the lead moves there, so they
  // can open it (finding 87).
  const newAssignee = parsed.data.assignedToId && parsed.data.assignedToId !== existing.assignedToId ? parsed.data.assignedToId : null;
  const movedTo = newAssignee ? await assigneeBranch(prisma, orgId, newAssignee) : null;
  const branchMove = movedTo && movedTo !== existing.branchId ? movedTo : null;

  const validSources: LeadSource[] = ["WALK_IN", "REFERRAL", "PHONE", "SOCIAL_MEDIA", "WEBSITE", "OTHER"];
  const source = validSources.includes(parsed.data.source as LeadSource)
    ? parsed.data.source as LeadSource
    : "WALK_IN";
  const followUpAt = parsed.data.followUpAt ? new Date(parsed.data.followUpAt) : null;

  const names = tidyLeadNames({
    fullName: sanitizeText(parsed.data.fullName),
    organization: sanitizeOptionalText(parsed.data.organization),
  });
  await prisma.lead.updateMany({
    where: leadAccessWhere,
    data: {
      fullName: names.fullName,
      phone: sanitizeText(parsed.data.phone),
      email: sanitizeOptionalText(parsed.data.email),
      organization: names.organization,
      interest: sanitizeOptionalText(parsed.data.interest),
      source,
      notes: sanitizeOptionalText(parsed.data.notes),
      estimatedValue: parsed.data.estimatedValue ?? null,
      followUpAt: followUpAt && !Number.isNaN(followUpAt.getTime()) ? followUpAt : null,
      assignedToId: parsed.data.assignedToId ?? undefined,
      ...(branchMove ? { branchId: branchMove } : {}),
    },
  });

  await prisma.leadActivity.create({
    data: {
      leadId,
      userId: user.id,
      type: "NOTE",
      note: "Lead details updated",
    },
  });
  if (branchMove && newAssignee) {
    const note = await branchMoveNote(prisma, orgId, branchMove, newAssignee);
    await prisma.leadActivity.create({ data: { leadId, userId: user.id, type: "NOTE", note } });
    await writeSystemAuditEvent({
      orgId, actorUserId: user.id, entityType: "Lead", entityId: leadId, action: "LEAD_BRANCH_MOVED", summary: note,
      before: { branchId: existing.branchId }, after: { branchId: branchMove, assignedToId: newAssignee },
    }).catch(() => null);
  }

  revalidatePath(`/sales/leads/${leadId}`);
  revalidatePath("/sales");
  // Moved away from someone limited to another branch: they can no longer open it.
  const limit = branchLimit(user);
  return { movedToBranch: branchMove, movedOutOfReach: Boolean(branchMove && limit && limit !== branchMove) };
}

// Quick-advance action used by inline forms in the lead list
export async function advanceLeadStageAction(formData: FormData) {
  const leadId    = String(formData.get("leadId") ?? "").trim();
  const newStatus = String(formData.get("newStatus") ?? "").trim() as LeadStatus;
  const reason    = String(formData.get("lostReason") ?? "").trim() || undefined;
  if (!leadId || !newStatus) return;
  await updateLeadStatus(leadId, newStatus, undefined, reason);
  await backToSalesList(newStatus === "LOST" ? "Marked as lost" : `Moved to ${newStatus.toLowerCase().replace(/_/g, " ")}`);
}

/** The kinds staff log by hand. STATUS_CHANGE and CONVERSION are written by the actions above. */
const LOGGABLE_ACTIVITY_TYPES: readonly LeadActivityType[] = [
  LeadActivityType.NOTE,
  LeadActivityType.CALL,
  LeadActivityType.EMAIL,
  LeadActivityType.MEETING,
];

export async function addLeadActivity(
  leadId: string,
  activity: { type: string; note: string },
) {
  const type = LOGGABLE_ACTIVITY_TYPES.find((t) => t === activity.type);
  if (!type) throw new Error("Pick a valid activity type");
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createLeads(user)) {
    throw new Error("Unauthorized");
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      orgId,
      ...leadScopeWhere(user, !can.viewAllSales(user)),
    },
    select: { id: true },
  });
  if (!lead) throw new Error("Lead not found");

  await prisma.leadActivity.create({
    data: {
      leadId,
      userId: user.id,
      type,
      note: sanitizeText(activity.note),
    },
  });

  revalidatePath(`/sales/leads/${leadId}`);
}

/**
 * Convert a WON lead into a customer, idempotently.
 *
 * Closes the CRM loop without re-typing: dedupes on the canonical
 * phone+orgId (links the existing client when the number is known),
 * otherwise creates the client from the lead's contact fields and stamps
 * lead.clientId. Throws on anything but WON — conversion means won.
 */
export async function convertLeadToClient(leadId: string): Promise<{ clientId: string }> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createLeads(user)) {
    throw new Error("Unauthorized");
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      orgId,
      ...leadScopeWhere(user, !can.viewAllSales(user)),
    },
    select: { id: true, status: true, fullName: true, phone: true, email: true, organization: true, clientId: true },
  });
  if (!lead) throw new Error("Lead not found");
  if (lead.clientId) return { clientId: lead.clientId };
  if (lead.status !== "WON") throw new Error("Only WON leads can be converted to a customer.");

  const existing = await prisma.client.findFirst({
    where: { phone: lead.phone, orgId },
    select: { id: true },
  });

  const clientId = existing?.id ?? (await prisma.client.create({
    data: {
      orgId,
      ...tidyClientNames(lead),
      phone: lead.phone,
      email: lead.email,
    },
    select: { id: true },
  })).id;

  await prisma.lead.updateMany({
    where: { id: leadId, orgId },
    data: { clientId },
  });
  await prisma.leadActivity.create({
    data: { leadId, userId: user.id, type: "CONVERSION", note: "Converted to customer" },
  });

  revalidatePath(`/sales/leads/${leadId}`);
  revalidatePath("/clients");
  return { clientId };
}

function quotationLineTotal(item: { quantity: number; unitPrice: number; discount: number }) {
  return item.quantity * item.unitPrice * (1 - item.discount / 100);
}

async function recalculateQuotationTotals(quotationId: string) {
  const [items, quotation] = await Promise.all([
    prisma.quotationItem.findMany({ where: { quotationId }, select: { lineTotal: true, partId: true } }),
    prisma.quotation.findUnique({ where: { id: quotationId }, select: { subtotal: true, vatAmount: true, taxRate: true, orgId: true, currency: true } }),
  ]);
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const inferredTaxRate = quotation?.taxRate ?? (
    quotation && quotation.subtotal > 0 && quotation.vatAmount > 0
      ? (quotation.vatAmount / quotation.subtotal) * 100
      : 0
  );
  // Re-sync VAT per product (exempt lines at 0, others at their own rate,
  // falling back to the quotation's rate). The stored/inferred rate stays the
  // master on/off, matching how the quotation was created.
  const partIds = [...new Set(items.map((i) => i.partId).filter((id): id is string => Boolean(id)))];
  const taxByPart = new Map<string, { taxable: boolean; taxRate: number | null }>();
  if (partIds.length && quotation?.orgId) {
    const parts = await prisma.part.findMany({
      where: { id: { in: partIds }, orgId: quotation.orgId },
      select: { id: true, taxable: true, taxRate: true },
    });
    for (const part of parts) taxByPart.set(part.id, { taxable: part.taxable, taxRate: part.taxRate });
  }
  const vat = computeLinesVat(
    items.map((i) => {
      const part = i.partId ? taxByPart.get(i.partId) : undefined;
      return { base: i.lineTotal, taxable: part ? part.taxable : true, ratePercent: part?.taxRate ?? null };
    }),
    { applicable: inferredTaxRate > 0, defaultRatePercent: inferredTaxRate, inclusive: false },
  );
  // createQuotationRecord rounds all three, this did not — so adding a line and
  // then deleting it left the quotation holding unrounded totals that no longer
  // matched what it was created with.
  const quoteCurrency = normalizeCurrency(quotation?.currency, "UGX");
  const roundedSubtotal = roundMoney(subtotal, quoteCurrency);
  const vatAmount = roundMoney(vat.vatAmount, quoteCurrency);
  await prisma.quotation.update({
    where: { id: quotationId },
    data: {
      subtotal: roundedSubtotal,
      vatAmount,
      totalAmount: roundMoney(roundedSubtotal + vatAmount, quoteCurrency),
    },
  });
}

async function assertEditableQuotation(quotationId: string, orgId: string, user: Awaited<ReturnType<typeof requireOrgSession>>["user"]) {
  const quote = await prisma.quotation.findFirst({
    where: {
      id: quotationId,
      orgId,
      status: "DRAFT",
      convertedToInvoiceId: null,
      ...branchWhere(user),
      ...(!can.viewAllSales(user) ? { createdById: user.id } : {}),
    },
    select: { id: true },
  });
  if (!quote) throw new Error("Draft quotation not found");
  return quote;
}

export async function updateQuotationStatus(quotationId: string, status: QuotationStatus) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  if (status === "SENT") {
    if (!can.createQuotations(user)) throw new Error("Unauthorized");
  } else if (status === "ACCEPTED") {
    if (!can.approveQuotations(user)) throw new Error("Unauthorized");
  } else {
    if (!can.createQuotations(user)) throw new Error("Unauthorized");
  }

  const accessWhere = {
    id: quotationId,
    orgId,
    ...branchWhere(user),
    ...(status === "ACCEPTED" || can.viewAllSales(user) ? {} : { createdById: user.id }),
  };
  const quotation = await prisma.quotation.findFirst({
    where: accessWhere,
    select: { id: true, status: true, validUntil: true, convertedToInvoiceId: true, leadId: true, quoteNumber: true, lead: { select: { fullName: true } } },
  });
  if (!quotation) throw new Error("Quotation not found");

  // Server-side state machine — a role check alone let any status jump to any
  // other (e.g. revert ACCEPTED→DRAFT to edit an approved quote, or re-accept a
  // rejected one). Enforce the allowed transitions here, not just in the UI.
  const ALLOWED_TRANSITIONS: Record<QuotationStatus, QuotationStatus[]> = {
    // A past rejection does not block approval; expiry does (see below). An
    // expired quotation is renewed first. VOID stays terminal.
    DRAFT: ["SENT", "ACCEPTED", "REJECTED", "EXPIRED", "VOID"],
    SENT: ["ACCEPTED", "REJECTED", "EXPIRED", "DRAFT", "VOID"],
    ACCEPTED: ["VOID"],
    REJECTED: ["ACCEPTED", "DRAFT", "SENT", "VOID"],
    EXPIRED: ["DRAFT", "SENT", "VOID"],
    VOID: [],
  };
  if (quotation.status === status) return; // idempotent no-op
  if (quotation.convertedToInvoiceId) throw new Error("Quotation has already been converted to an invoice");
  if (status === "ACCEPTED") {
    const refusal = quotationApprovalRefusal(quotation, new Date(), await loadOrgZone(orgId));
    if (refusal) throw new Error(refusal);
  }
  if (!ALLOWED_TRANSITIONS[quotation.status]?.includes(status)) {
    throw new Error(`Cannot change quotation from ${quotation.status} to ${status}`);
  }

  const now = new Date();
  const result = await prisma.quotation.updateMany({
    where: accessWhere,
    data: {
      status,
      ...(status === "SENT" ? { sentAt: now } : {}),
      ...(status === "ACCEPTED" ? { acceptedAt: now, approvedById: user.id } : {}),
      ...(status === "REJECTED" ? { rejectedAt: now } : {}),
    },
  });
  if (result.count === 0) throw new Error("Quotation not found");

  if (quotation.leadId) {
    if (status === "SENT") {
      await prisma.lead.updateMany({
        where: { id: quotation.leadId, orgId, status: { notIn: ["WON", "LOST", "STALE"] } },
        data: { status: "PROPOSAL_SENT" },
      });
      await prisma.leadActivity.create({
        data: { leadId: quotation.leadId, userId: user.id, type: "STATUS_CHANGE", note: "Quotation sent" },
      });
    }
    if (status === "ACCEPTED") {
      // Wins the lead once and gives it a customer (lib/sales/quotation-acceptance.ts).
      await prisma.$transaction((tx) => acceptQuotation(tx, { orgId, quotationId, actorId: user.id, via: "accept", now }));
    }
  }

  revalidatePath(`/documents/quotations/${quotationId}`);
  if (quotation.leadId) revalidatePath(`/sales/leads/${quotation.leadId}`);
  revalidatePath("/sales");
  if (status === "ACCEPTED" || status === "REJECTED") {
    notifyQuotationStatus({
      orgId,
      quotationRef: quotation.quoteNumber ?? quotationId,
      status,
      clientName: quotation.lead?.fullName ?? "Client",
      actorName: user.name ?? user.email ?? "Unknown",
    }).catch(() => {});
  }
}

/**
 * Give a quotation a new valid-until day. An expired one reopens (as sent, or
 * as a draft if it never went out) so it can be approved again. With `edit` it
 * goes back to draft, where its details and prices can be changed.
 */
export async function renewQuotation(quotationId: string, validUntil: string, options: { edit?: boolean } = {}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  const where = { id: quotationId, orgId, convertedToInvoiceId: null, ...branchWhere(user), ...(can.viewAllSales(user) ? {} : { createdById: user.id }) };
  const quotation = await prisma.quotation.findFirst({
    where,
    select: { id: true, status: true, sentAt: true, validUntil: true, quoteNumber: true, leadId: true },
  });
  if (!quotation) throw new Error("Quotation not found");
  const renewed = renewedQuotation(quotation, validUntil.trim(), new Date(), await loadOrgZone(orgId), { edit: options.edit === true });
  if (!renewed) throw new Error("Choose a valid-until date of today or later.");

  // Guarded on the status read above, so a decision made meanwhile is not undone.
  const result = await prisma.quotation.updateMany({ where: { ...where, status: quotation.status }, data: renewed });
  if (result.count === 0) throw new Error("This quotation changed while you were renewing it. Reload and try again.");
  await recordAudit({
    orgId,
    actorUserId: user.id,
    entityType: "Quotation",
    entityId: quotation.id,
    action: "QUOTATION_RENEWED",
    summary: `${quotation.quoteNumber ?? "Quotation"} ${options.edit ? "reopened to edit" : "renewed"}, valid until ${validUntil.trim()}`,
    before: { status: quotation.status, validUntil: quotation.validUntil?.toISOString() ?? null },
    after: { status: renewed.status, validUntil: renewed.validUntil.toISOString() },
  });

  revalidatePath(`/documents/quotations/${quotationId}`);
  if (quotation.leadId) revalidatePath(`/sales/leads/${quotation.leadId}`);
  revalidatePath("/sales");
}

/**
 * Turn a caller-supplied partId into one we are willing to store.
 *
 * The id arrives in a form body, so it is not trusted: an id belonging to
 * another org would otherwise link a line to a stock item its tenant cannot
 * see. Anything that does not resolve within this org clears the link rather
 * than failing the save — the line is still a valid free-text line.
 */
async function resolveOrgPartId(partId: string | null | undefined, orgId: string): Promise<string | null> {
  const id = partId?.trim();
  if (!id) return null;
  const part = await prisma.part.findFirst({ where: { id, orgId }, select: { id: true } });
  return part?.id ?? null;
}

/** Someone who may not change prices quotes an item at its own price or more. */
async function refuseLowQuote(quotationId: string, orgId: string, line: { partId: string; quantity: number; unitPrice: number }) {
  const [quotation, part] = await Promise.all([
    prisma.quotation.findFirst({ where: { id: quotationId, orgId }, select: { exchangeRateToBase: true, client: { select: { wholesale: true } } } }),
    prisma.part.findFirst({ where: { id: line.partId, orgId }, select: { id: true, name: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true } }),
  ]);
  if (!part) return;
  const low = findLineBelowMinimum([line], [part], { rateToHome: quotation?.exchangeRateToBase || 1, wholesaleClient: quotation?.client?.wholesale });
  if (low) throw new Error(`${part.name} cannot be quoted below its price of ${low.part.sellingPrice}. You are not allowed to change prices.`);
}

export async function addQuotationItem(
  quotationId: string,
  item: { description: string; quantity: number; unitPrice: number; discount: number; partId?: string | null },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  await assertEditableQuotation(quotationId, orgId, user);
  const partId = await resolveOrgPartId(item.partId, orgId);
  if (partId && !can.changePrices(user)) await refuseLowQuote(quotationId, orgId, { partId, quantity: item.quantity, unitPrice: item.unitPrice });
  const discount = can.overrideDiscount(user) ? Math.max(0, Math.min(100, item.discount)) : 0;
  const lineTotal = quotationLineTotal({ ...item, discount });

  await prisma.quotationItem.create({
    data: {
      quotationId,
      // Scoped: a partId from a form is a caller-supplied id, so it is only
      // honoured when the part belongs to this org.
      partId,
      description: sanitizeText(item.description),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount,
      lineTotal,
    },
  });

  await recalculateQuotationTotals(quotationId);

  revalidatePath(`/documents/quotations/${quotationId}`);
}

export async function updateQuotationDetails(
  quotationId: string,
  data: { issueDate?: string; validUntil?: string; notes?: string },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  await assertEditableQuotation(quotationId, orgId, user);

  await prisma.quotation.update({
    where: { id: quotationId },
    data: {
      ...(data.issueDate !== undefined ? { issueDate: data.issueDate ? new Date(data.issueDate) : null } : {}),
      validUntil: data.validUntil ? new Date(data.validUntil) : null,
      notes: sanitizeOptionalText(data.notes),
    },
  });

  revalidatePath(`/documents/quotations/${quotationId}`);
  revalidatePath("/sales");
}

export async function updateQuotationItem(
  itemId: string,
  item: { description: string; quantity: number; unitPrice: number; discount: number; partId?: string | null },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  const existing = await prisma.quotationItem.findFirst({
    where: { id: itemId, quotation: { orgId } },
    select: { quotationId: true, partId: true, quantity: true, unitPrice: true, discount: true, quotation: { select: { createdById: true, status: true, convertedToInvoiceId: true } } },
  });
  if (!existing) throw new Error("Quotation item not found");
  await assertEditableQuotation(existing.quotationId, orgId, user);
  const partId = await resolveOrgPartId(item.partId, orgId);
  if (!can.changePrices(user)) {
    // Another item, or fewer of it, is a new price; the one saved no longer answers for it.
    const newPrice = partId !== existing.partId || item.quantity < existing.quantity;
    if (partId && newPrice) await refuseLowQuote(existing.quotationId, orgId, { partId, quantity: item.quantity, unitPrice: item.unitPrice });
    if (!(partId && partId !== existing.partId) && item.unitPrice < existing.unitPrice - 0.005) {
      throw new Error("You are not allowed to lower a price.");
    }
  }

  const discount = can.overrideDiscount(user) ? Math.max(0, Math.min(100, item.discount)) : 0;
  const lineTotal = quotationLineTotal({ ...item, discount });

  await prisma.quotationItem.update({
    where: { id: itemId },
    data: {
      partId,
      description: sanitizeText(item.description),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount,
      lineTotal,
    },
  });

  await recalculateQuotationTotals(existing.quotationId);
  revalidatePath(`/documents/quotations/${existing.quotationId}`);
}

export async function removeQuotationItem(itemId: string) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  const item = await prisma.quotationItem.findFirst({
    where: { id: itemId, quotation: { orgId, ...branchWhere(user), ...(!can.viewAllSales(user) ? { createdById: user.id } : {}) } },
    select: { quotationId: true },
  });
  if (!item) return;
  await assertEditableQuotation(item.quotationId, orgId, user);

  await prisma.quotationItem.delete({ where: { id: itemId } });
  await recalculateQuotationTotals(item.quotationId);

  revalidatePath(`/documents/quotations/${item.quotationId}`);
}

export async function deleteQuotation(quotationId: string) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, ["SALES", "INVOICING"]);
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.createQuotations(user)) throw new Error("Unauthorized");

  await assertEditableQuotation(quotationId, orgId, user);
  await prisma.quotation.delete({ where: { id: quotationId } });

  revalidatePath("/sales");
  revalidatePath("/documents/quotations");
  redirect(flash("/documents/quotations", "Quotation deleted"));
}

/**
 * Bring leads in from a spreadsheet. A phone number that already belongs to a
 * lead is skipped and counted in the result, never added a second time.
 */
export async function importLeadsAction(_state: ImportResult, formData: FormData): Promise<ImportResult> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not allowed." };
  }
  // A file adds leads for the whole team, so it takes someone who sees them all.
  if (!can.createLeads(user) || !can.viewAllSales(user)) return { error: "Only someone who manages sales can import leads." };

  const upload = await readCsvUpload(formData);
  if ("error" in upload) return { error: upload.error };
  const [headers, ...lines] = upload.rows;
  const col = mapColumns(headers, LEAD_COLUMNS);
  if (col.fullName < 0 || col.phone < 0) {
    return { error: `Couldn't find a name and a phone column. Found: ${headers.map((h) => h.trim()).join(", ")}.` };
  }

  // Whole business on purpose: a phone already on a lead of any branch is a
  // duplicate, not a new lead (ADR-012 limits reading, not this check).
  const existing = await prisma.lead.findMany({ where: { orgId }, select: { id: true, phone: true, status: true } });
  const plan = planLeadImport({ lines, col, existingLeads: existing });
  const { leads } = plan;
  const skipped = [...plan.skipped];
  if (leads.length > 0) {
    const branchId = await branchForNewRecord(prisma, orgId, user);
    await prisma.lead.createMany({
      data: leads.map(({ followUpDay, ...lead }) => ({
        ...lead,
        followUpAt: followUpDay ? followUpMoment(followUpDay) : null,
        orgId,
        branchId,
        createdById: user.id,
      })),
    });
  }

  // A date on a line for a lead already in care is a new follow-up date for
  // that lead, and only one the importer may change (their branch).
  let updated = 0;
  if (plan.followUps.length > 0) {
    const reachable = new Set(
      (await prisma.lead.findMany({
        where: { orgId, id: { in: plan.followUps.map((f) => f.id) }, ...leadScopeWhere(user, false) },
        select: { id: true },
      })).map((l) => l.id),
    );
    const dated = plan.followUps.filter((f) => {
      if (reachable.has(f.id)) return true;
      skipped.push({ line: f.line, reason: `Phone ${f.phone} is a lead of another branch; no date set` });
      return false;
    });
    await prisma.$transaction(async (tx) => {
      for (const f of dated) {
        await tx.lead.updateMany({ where: { id: f.id, orgId }, data: { followUpAt: followUpMoment(f.day) } });
        await tx.leadActivity.create({
          data: { leadId: f.id, userId: user.id, type: "NOTE", note: `Follow-up set for ${formatEATDate(followUpMoment(f.day))} from a spreadsheet` },
        });
      }
    });
    updated = dated.length;
    skipped.sort((a, b) => a.line - b.line);
  }
  await recordAudit({
    orgId,
    actorUserId: user.id,
    entityType: "Lead",
    entityId: "import",
    action: "LEADS_IMPORTED",
    summary: `Imported ${leads.length} leads from a spreadsheet${updated > 0 ? `, set follow-up dates on ${updated} existing leads` : ""} (${skipped.length} skipped)`,
  });
  revalidatePath("/sales");
  return { created: leads.length, updated, skipped };
}

/**
 * Tidy the names of leads saved before names were tidied on save: the ones the
 * person ticked in the preview on the leads page, re-checked here so nothing
 * changes that the preview did not show. One audit entry keeps every before and
 * after.
 */
export async function tidyLeadNamesAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  // The whole team's leads, so the same people who may import them.
  if (!can.createLeads(user) || !can.viewAllSales(user)) throw new Error("Unauthorized");

  const ids = formData.getAll("id").map(String).filter(Boolean);
  if (ids.length === 0) redirect(flash("/sales?tab=leads", "No names were ticked"));

  const leads = await prisma.lead.findMany({
    where: { orgId, id: { in: ids }, ...leadScopeWhere(user, false) },
    select: { id: true, fullName: true, organization: true },
  });
  const changes = planNameTidy(leads);
  if (changes.length > 0) {
    await prisma.$transaction(async (tx) => {
      for (const change of changes) {
        await tx.lead.updateMany({ where: { id: change.id, orgId }, data: { fullName: change.after[0], organization: change.after[1] } });
      }
      await recordAudit(
        {
          orgId,
          actorUserId: user.id,
          entityType: "Lead",
          entityId: "tidy-names",
          action: "LEAD_NAMES_TIDIED",
          summary: `Tidied the names of ${changes.length} lead${changes.length === 1 ? "" : "s"}`,
          before: changes.map((c) => ({ id: c.id, fullName: c.before[0], organization: c.before[1] })),
          after: changes.map((c) => ({ id: c.id, fullName: c.after[0], organization: c.after[1] })),
        },
        tx,
      );
    });
  }
  revalidatePath("/sales");
  redirect(flash("/sales?tab=leads", `Tidied ${changes.length} lead name${changes.length === 1 ? "" : "s"}`));
}

/**
 * The row menu's quick changes: a follow-up date, or who looks after the lead.
 * They go through updateLeadDetails with everything else as it is, so the
 * same checks apply (who may be given work, a move to the assignee's branch).
 */
async function patchLeadFromMenu(leadId: string, patch: { followUpAt?: string; assignedToId?: string }) {
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, orgId, ...leadScopeWhere(user, !can.viewAllSales(user)) },
  });
  if (!lead) throw new Error("Lead not found");
  await updateLeadDetails(leadId, {
    fullName: lead.fullName,
    phone: lead.phone,
    email: lead.email ?? "",
    organization: lead.organization ?? undefined,
    interest: lead.interest ?? undefined,
    source: lead.source,
    notes: lead.notes ?? undefined,
    estimatedValue: lead.estimatedValue ?? undefined,
    followUpAt: patch.followUpAt ?? (lead.followUpAt ? lead.followUpAt.toISOString() : undefined),
    assignedToId: patch.assignedToId ?? lead.assignedToId ?? undefined,
  });
}

export type SpreadFollowUpsResult =
  | { error: string }
  | { done: number; skipped: number; firstDay: string | null; lastDay: string | null };

const MAX_SPREAD = 500;

/**
 * The leads list's bulk "Spread follow ups": the ticked leads get follow-up
 * dates, `perDay` a working day from `start` (Sundays and public holidays
 * skipped), in the order they were ticked from the list. Optionally they are
 * all given to one person, with the same checks as the row menu's "Give to".
 * Won and lost leads, and leads the person may not change, are left alone.
 */
export async function spreadLeadFollowUpsAction(input: {
  ids: string[];
  start: string;
  perDay: number;
  assignedToId?: string;
}): Promise<SpreadFollowUpsResult> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not allowed." };
  }
  if (!can.createLeads(user)) return { error: "Only someone who works leads can set follow-up dates." };

  const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).map(String).filter(Boolean))];
  if (ids.length === 0) return { error: "Tick at least one lead." };
  if (ids.length > MAX_SPREAD) return { error: `Spread up to ${MAX_SPREAD} leads at a time.` };
  const start = String(input.start ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(`${start}T00:00:00Z`))) return { error: "Choose a start date." };
  if (start < eatDateKey(new Date(), await loadOrgZone(orgId))) return { error: "The start date has passed." };
  const perDay = Math.floor(Number(input.perDay));
  if (!Number.isFinite(perDay) || perDay < 1 || perDay > MAX_PER_DAY) return { error: `Leads a day must be 1 to ${MAX_PER_DAY}.` };

  const assignedToId = String(input.assignedToId ?? "").trim() || null;
  let assigneeName: string | null = null;
  if (assignedToId) {
    const assignee = await prisma.user.findFirst({ where: { id: assignedToId, ...leadAssigneeWhere(orgId) }, select: { name: true } });
    if (!assignee) return { error: "That person cannot be given leads." };
    assigneeName = assignee.name;
  }

  const found = await prisma.lead.findMany({
    where: { id: { in: ids }, orgId, ...leadScopeWhere(user, !can.viewAllSales(user)), status: { notIn: ["WON", "LOST"] } },
    select: { id: true, branchId: true, assignedToId: true },
  });
  const byId = new Map(found.map((l) => [l.id, l]));
  const ordered = ids.filter((id) => byId.has(id));
  if (ordered.length === 0) return { error: "None of the ticked leads can be given a date (won and lost leads are left alone)." };

  const movedTo = assignedToId ? await assigneeBranch(prisma, orgId, assignedToId) : null;
  const moveNote = movedTo && assignedToId ? await branchMoveNote(prisma, orgId, movedTo, assignedToId) : null;
  const plan = spreadFollowUps(ordered, start, perDay);

  await prisma.$transaction(async (tx) => {
    for (const { id, day } of plan) {
      const lead = byId.get(id)!;
      const newOwner = assignedToId && assignedToId !== lead.assignedToId;
      const branchMove = newOwner && movedTo && movedTo !== lead.branchId ? movedTo : null;
      await tx.lead.updateMany({
        where: { id, orgId },
        data: {
          followUpAt: followUpMoment(day),
          ...(newOwner ? { assignedToId } : {}),
          ...(branchMove ? { branchId: branchMove } : {}),
        },
      });
      const note = `Follow-up set for ${formatEATDate(followUpMoment(day))}${newOwner ? `, given to ${assigneeName}` : ""}`;
      await tx.leadActivity.create({ data: { leadId: id, userId: user.id, type: "NOTE", note } });
      if (branchMove && moveNote) await tx.leadActivity.create({ data: { leadId: id, userId: user.id, type: "NOTE", note: moveNote } });
    }
    await recordAudit(
      {
        orgId,
        actorUserId: user.id,
        entityType: "Lead",
        entityId: "spread-follow-ups",
        action: "LEAD_FOLLOW_UPS_SPREAD",
        summary: `Spread follow-ups for ${plan.length} lead${plan.length === 1 ? "" : "s"}, ${perDay} a day from ${start}${assigneeName ? `, given to ${assigneeName}` : ""}`,
        before: found.map((l) => ({ id: l.id, assignedToId: l.assignedToId, branchId: l.branchId })),
        after: plan,
      },
      tx,
    );
  });

  revalidatePath("/sales");
  return { done: plan.length, skipped: ids.length - plan.length, firstDay: plan[0]?.day ?? null, lastDay: plan.at(-1)?.day ?? null };
}

/** Back to the list as it was (same tab, filter and page), with a line saying what was done. */
async function backToSalesList(message: string): Promise<never> {
  const { headers } = await import("next/headers");
  const referer = (await headers()).get("referer");
  let path = "/sales?tab=leads";
  try {
    const url = referer ? new URL(referer) : null;
    if (url && url.pathname === "/sales") path = `${url.pathname}${url.search}`;
  } catch {
    // Not a usable address; the leads list will do.
  }
  redirect(flash(path, message));
}

export async function setLeadFollowUpAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "").trim();
  const date = String(formData.get("followUpAt") ?? "").trim();
  if (!leadId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  // Midday in Kampala, so the date reads the same in every report.
  await patchLeadFromMenu(leadId, { followUpAt: `${date}T09:00:00.000Z` });
  revalidatePath("/sales");
  await backToSalesList("Follow-up date set");
}

export async function assignLeadAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "").trim();
  const assignedToId = String(formData.get("assignedToId") ?? "").trim();
  if (!leadId || !assignedToId) return;
  await patchLeadFromMenu(leadId, { assignedToId });
  revalidatePath("/sales");
  await backToSalesList("Lead given");
}

/** A call made from the list, written to the lead's history so it stops counting as quiet. */
export async function logLeadCallAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  if (!leadId) return;
  await addLeadActivity(leadId, { type: "CALL", note: note || "Called" });
  revalidatePath("/sales");
  await backToSalesList("Call logged");
}
