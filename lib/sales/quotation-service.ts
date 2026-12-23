import { recordAudit } from "@/lib/audit/record";
import { claimDocument } from "@/lib/plan-limits";
import { revalidatePath } from "next/cache";
import { tidyClientNames } from "@/lib/names/tidy";
import { resolveSalesPersonId } from "@/lib/sales/sales-person";

import { computeLinesVat } from "@/lib/commercial/vat";
import { branchWhere } from "@/lib/branches/scope";
import { isBelowCost } from "@/lib/commercial/margin-guard";
import { findLineBelowMinimum } from "@/lib/commercial/price-floor";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { can } from "@/lib/permissions";
import { normalizeCurrency, readCurrencyAndRate, roundMoney } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { branchForNewRecord } from "@/lib/branches/scope";

export type CreateQuotationInput = {
  leadId?: string;
  clientId?: string;
  jobId?: string;
  /** Who the sale is credited to; the person raising it when absent. */
  salesPersonId?: string;
  newClient?: {
    fullName?: string;
    phone?: string;
    email?: string;
    organization?: string;
    address?: string;
  };
  issueDate?: string;
  validUntil?: string;
  notes?: string;
  taxApplicable?: boolean;
  taxRate?: number;
  taxLabel?: string;
  /** Document currency. Defaults to the organisation's own when absent. */
  currency?: string;
  /** Base units per 1 unit of `currency`; required when they differ. */
  exchangeRate?: string | number;
  items: Array<{
    partId?: string | null;
    description: string;
    quantity: number;
    unitPrice: number;
    discount: number;
  }>;
};

function quotationLineTotal(item: { quantity: number; unitPrice: number; discount: number }) {
  return item.quantity * item.unitPrice * (1 - item.discount / 100);
}

export async function createQuotationRecord(data: CreateQuotationInput) {
  const { user, orgId } = await requireOrgSession();
  if (!can.createQuotations(user)) {
    throw new Error("Unauthorized");
  }
  const requestedNewClient = data.newClient && (data.newClient.fullName || data.newClient.phone)
    ? {
        ...tidyClientNames({
          fullName: sanitizeText(String(data.newClient.fullName ?? "")),
          organization: sanitizeOptionalText(data.newClient.organization),
        }),
        phone: sanitizeText(String(data.newClient.phone ?? "")),
        email: sanitizeOptionalText(data.newClient.email),
        address: sanitizeOptionalText(data.newClient.address),
      }
    : null;
  // A repair has its own quotation on the job; a sales quotation is raised for
  // a client or a lead only (owner 2026-12-08, finding 61).
  if (data.jobId) {
    throw new Error("A repair is quoted from its job. Raise a sales quotation for a client or a lead.");
  }
  if (!data.leadId && !data.clientId && !requestedNewClient) {
    throw new Error("Choose a customer source or create a new client for this quotation");
  }
  if (requestedNewClient && (requestedNewClient.fullName.length < 2 || requestedNewClient.phone.length < 3)) {
    throw new Error("New client requires a name and phone number");
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Add at least one quotation item");
  }

  const items = data.items.map((item) => {
    const partId = item.partId ? String(item.partId).trim() : null;
    const description = String(item.description ?? "").trim();
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const requestedDiscount = Number(item.discount);
    if (!description || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error("Each quotation item needs a description, quantity, and valid price");
    }
    if (!Number.isFinite(requestedDiscount) || requestedDiscount < 0 || requestedDiscount > 100) {
      throw new Error("Discount must be between 0 and 100");
    }
    const discount = can.overrideDiscount(user) ? requestedDiscount : 0;
    return { partId, description, quantity, unitPrice, discount, lineTotal: quotationLineTotal({ quantity, unitPrice, discount }) };
  });

  // Currency must follow the org, not a process-wide env var (multi-tenant).
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }).catch(() => null);
  const baseCurrency = normalizeCurrency(org?.baseCurrency, process.env.APP_CURRENCY ?? "UGX");

  // A quote may be raised in a currency the business does not keep its books
  // in. The rate is captured here and stored on the row, so the shilling value
  // of this quote is fixed at the moment it was agreed rather than moving with
  // the market every time someone opens it.
  const money = readCurrencyAndRate({
    currency: data.currency ?? baseCurrency,
    exchangeRate: data.exchangeRate,
    baseCurrency,
  });
  if (money.error) throw new Error(money.error);
  const currency = money.currency;
  // Round to the currency's minor unit so subtotal + tax === total to the shilling.
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0), currency);
  const requestedTaxRate = Number(data.taxRate);
  const taxRate = data.taxApplicable ? Math.min(Math.max(Number.isFinite(requestedTaxRate) ? requestedTaxRate : 0, 0), 100) : 0;

  // Validate quoted products and read their tax profile in the same query, so
  // VAT is charged per product: exempt products at 0, others at their own rate,
  // falling back to the quotation's chosen rate. The chosen rate stays the
  // master on/off — when it's off, nothing is taxed.
  const partIds = [...new Set(items.map((item) => item.partId).filter((partId): partId is string => Boolean(partId)))];
  const taxByPart = new Map<string, { taxable: boolean; taxRate: number | null }>();
  if (partIds.length) {
    const validParts = await prisma.part.findMany({
      where: { id: { in: partIds }, orgId, isActive: true },
      select: { id: true, name: true, taxable: true, taxRate: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, unitCost: true },
    });
    if (validParts.length !== partIds.length) throw new Error("One or more quoted products are inactive or not found");
    for (const part of validParts) taxByPart.set(part.id, { taxable: part.taxable, taxRate: part.taxRate });

    // A product's selling price is its minimum: a quotation may be negotiated
    // up, never below the floor. Same rule as the POS till, enforced here so it
    // holds regardless of what the form sent. Compared in base currency: the
    // floor and the cost are base-denominated while the line may be foreign.
    const rate = currency === baseCurrency ? 1 : (money.exchangeRateToBase ?? 1);
    const floors = new Map(validParts.map((part) => [part.id, part]));
    const buyer = data.clientId || requestedNewClient
      ? await prisma.client.findFirst({ where: { orgId, ...(data.clientId ? { id: data.clientId } : { phone: requestedNewClient?.phone }) }, select: { wholesale: true } })
      : null;
    const below = findLineBelowMinimum(items, validParts, { rateToHome: rate, wholesaleClient: buyer?.wholesale });
    if (below) throw new Error(`${below.part.name} cannot be quoted below its minimum of ${below.part.sellingPrice}`);
    for (const item of items) {
      if (!item.partId) continue;
      const part = floors.get(item.partId);
      const basePrice = item.unitPrice * rate;
      // A price below cost is a certain loss — rejected even where the
      // selling-price floor would allow it (e.g. deep line discounts).
      if (isBelowCost({ unitPrice: basePrice, discountPct: item.discount, unitCost: part?.unitCost ?? null })) {
        throw new Error(`${part?.name ?? "Item"} cannot be quoted below its cost`);
      }
    }
  }

  const vat = computeLinesVat(
    items.map((item) => {
      const part = item.partId ? taxByPart.get(item.partId) : undefined;
      return { base: item.lineTotal, taxable: part ? part.taxable : true, ratePercent: part?.taxRate ?? null };
    }),
    { applicable: Boolean(data.taxApplicable), defaultRatePercent: taxRate, inclusive: false },
  );
  const vatAmount = roundMoney(vat.vatAmount, currency);
  const taxLabel = vatAmount > 0 ? sanitizeText(String(data.taxLabel || "Tax")).slice(0, 32) : null;
  const totalAmount = roundMoney(subtotal + vatAmount, currency);

  // The quotation takes its lead's branch, else its maker's (ADR-012).
  let sourceBranchId: string | null = null;
  if (data.leadId) {
    const lead = await prisma.lead.findFirst({
      where: {
        id: data.leadId,
        orgId,
        ...branchWhere(user),
        ...(!can.viewAllSales(user) ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] } : {}),
      },
      select: { id: true, branchId: true },
    });
    if (!lead) throw new Error("Lead not found");
    sourceBranchId = lead.branchId;
  }

  let clientId = data.clientId || null;
  if (clientId) {
    const client = await prisma.client.findFirst({ where: { id: clientId, orgId }, select: { id: true } });
    if (!client) throw new Error("Client not found");
  }
  if (requestedNewClient) {
    const existingClient = await prisma.client.findFirst({
      where: { phone: requestedNewClient.phone, orgId },
      select: { id: true, email: true, organization: true, address: true },
    });
    if (existingClient) {
      clientId = existingClient.id;
      const fillMissing: { email?: string | null; organization?: string | null; address?: string | null } = {};
      if (!existingClient.email && requestedNewClient.email) fillMissing.email = requestedNewClient.email;
      if (!existingClient.organization && requestedNewClient.organization) fillMissing.organization = requestedNewClient.organization;
      if (!existingClient.address && requestedNewClient.address) fillMissing.address = requestedNewClient.address;
      if (Object.keys(fillMissing).length > 0) {
        await prisma.client.update({ where: { id: existingClient.id }, data: fillMissing });
      }
    } else {
      clientId = null;
    }
  }

  const quotation = await prisma.$transaction(async (tx) => {
    await claimDocument(tx, orgId);
    if (requestedNewClient && !clientId) {
      const createdClient = await tx.client.create({
        data: {
          orgId,
          fullName: requestedNewClient.fullName,
          phone: requestedNewClient.phone,
          email: requestedNewClient.email,
          organization: requestedNewClient.organization,
          address: requestedNewClient.address,
        },
        select: { id: true },
      });
      clientId = createdClient.id;
    }
    const quoteNumber = await nextDocumentNumber(tx, "EST", "quotation", orgId);
    const branchId = await branchForNewRecord(tx, orgId, user, sourceBranchId);
    const created = await tx.quotation.create({
      data: {
        quoteNumber,
        orgId,
        branchId,
        leadId: data.leadId || null,
        clientId,
        createdById: user.id,
        salesPersonId: await resolveSalesPersonId(tx, orgId, data.salesPersonId, user.id),
        status: "DRAFT",
        subtotal,
        vatAmount,
        taxLabel,
        taxRate: vatAmount > 0 ? taxRate : null,
        totalAmount,
        currency,
        exchangeRateToBase: money.exchangeRateToBase,
        issueDate: data.issueDate ? new Date(data.issueDate) : new Date(),
        validUntil: data.validUntil ? new Date(data.validUntil) : null,
        notes: data.notes ? sanitizeText(data.notes) : null,
        items: {
          create: items.map((item) => ({
            partId: item.partId,
            description: sanitizeText(item.description),
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.discount,
            lineTotal: item.lineTotal,
          })),
        },
      },
    });
    await recordAudit({
      orgId,
      actorUserId: user.id,
      entityType: "Quotation",
      entityId: created.id,
      action: "QUOTATION_CREATED",
      summary: `${created.quoteNumber} created`,
    }, tx);
    return created;
  });

  revalidatePath("/sales");
  revalidatePath("/documents/quotations");
  return quotation;
}
