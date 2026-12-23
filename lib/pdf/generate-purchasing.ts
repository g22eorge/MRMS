import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { amountInWords } from "@/lib/amount-in-words";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import type { DocumentPdfResult } from "@/lib/pdf/document-renderers";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { methodWords } from "@/lib/pdf/pdf-text";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { PurchasingDocument, type PurchasingDocumentProps } from "@/lib/pdf/PurchasingDocument";
import { prisma } from "@/lib/prisma";

/**
 * The four purchasing documents as PDFs: what each one says, and the lookup
 * that finds it. The lookup takes the business and the caller's branch
 * condition (lib/branches/scope.ts `branchWhere`), so a record of another
 * business or another branch is not found, exactly as the route had it.
 */

export const PURCHASING_KINDS = ["purchase-request", "purchase-order", "goods-received", "supplier-bill", "supplier-credit"] as const;
export type PurchasingKind = (typeof PURCHASING_KINDS)[number];

export function isPurchasingKind(value: string): value is PurchasingKind {
  return (PURCHASING_KINDS as readonly string[]).includes(value);
}

/** The parts of the page that are the same whatever the kind. */
type Body = Omit<PurchasingDocumentProps, "branding">;

type Supplier = { name: string; contactName?: string | null; email?: string | null; phone?: string | null; address?: string | null; tin?: string | null };
type Person = { name?: string | null; email?: string | null } | null | undefined;

const date = (value: Date | null | undefined) => (value ? formatEATDocDate(value) : "");
const person = (p: Person) => p?.name?.trim() || p?.email?.trim() || "";
const poNumber = (po: { id: string; reference?: string | null }) => po.reference?.trim() || `PO-${po.id.slice(-6).toUpperCase()}`;

function supplierParty(supplier: Supplier | null | undefined, label = "Supplier"): PurchasingDocumentProps["parties"][number] | null {
  if (!supplier) return null;
  return {
    label,
    name: supplier.name,
    lines: [
      supplier.contactName ? `Attn: ${supplier.contactName}` : "",
      supplier.phone ?? "",
      supplier.email ?? "",
      supplier.address ?? "",
      supplier.tin ? `TIN ${supplier.tin}` : "",
    ],
  };
}

/** Words for a document that is not final, printed as a mark under the number. */
const NOT_FINAL: Record<string, string> = {
  DRAFT: "Draft: not yet issued",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

// ── Purchase request ───────────────────────────────────────────────────────

export type PurchaseRequestRecord = {
  requestNumber: string;
  status: string;
  priority: string;
  createdAt: Date;
  neededBy: Date | null;
  reason: string | null;
  notes: string | null;
  reviewNote: string | null;
  supplier: Supplier | null;
  requestedBy: Person;
  reviewedBy: Person;
  convertedPo: { id: string; reference: string | null } | null;
  items: Array<{ description: string; quantity: number; estimatedUnitCost: number | null }>;
};

export function purchaseRequestBody(request: PurchaseRequestRecord, currency: string): Body {
  const lines = request.items.map((item) => ({
    ...item,
    value: item.estimatedUnitCost == null ? null : item.quantity * item.estimatedUnitCost,
  }));
  const total = lines.reduce((sum, line) => sum + (line.value ?? 0), 0);
  const supplier = supplierParty(request.supplier, "Suggested supplier");
  return {
    title: "Purchase request",
    number: request.requestNumber,
    statusMark: request.status === "DRAFT" ? "Draft: not yet submitted" : NOT_FINAL[request.status] ?? null,
    headline: total > 0 ? { label: "Estimated value", value: formatMoney(total, currency) } : null,
    parties: [
      { label: "Requested by", name: person(request.requestedBy), lines: [] },
      ...(supplier ? [supplier] : []),
    ],
    details: [
      { label: "Date", value: date(request.createdAt) },
      { label: "Status", value: methodWords(request.status) },
      { label: "Needed by", value: date(request.neededBy) },
      { label: "Priority", value: methodWords(request.priority) },
      { label: "Reviewed by", value: person(request.reviewedBy) },
      { label: "Purchase order", value: request.convertedPo ? poNumber(request.convertedPo) : "" },
    ],
    columns: [
      { key: "qty", label: "Qty", width: "9%", align: "center" },
      { key: "rate", label: "Est. unit cost", width: "19%", muted: true },
      { key: "value", label: "Est. value", width: "19%", strong: true },
    ],
    rows: lines.map((line) => ({
      description: line.description,
      cells: {
        qty: String(line.quantity),
        rate: line.estimatedUnitCost == null ? "" : formatMoney(line.estimatedUnitCost, currency),
        value: line.value == null ? "" : formatMoney(line.value, currency),
      },
    })),
    emptyText: "No items on this request.",
    totals: [{ label: "Estimated total", value: formatMoney(total, currency), grand: true }],
    amountWords: total > 0 ? amountInWords(total, currency) : null,
    notes: [
      { label: "Reason", text: request.reason ?? "" },
      { label: "Notes", text: request.notes ?? "" },
      { label: "Review note", text: request.reviewNote ?? "" },
    ],
    signatures: ["Requested by", "Approved by"],
  };
}

// ── Purchase order ─────────────────────────────────────────────────────────

export type PurchaseOrderRecord = {
  id: string;
  reference: string | null;
  status: string;
  currency: string | null;
  createdAt: Date;
  orderedAt: Date | null;
  expectedAt: Date | null;
  notes: string | null;
  supplier: Supplier;
  branch: { name: string; address: string | null; phone: string | null } | null;
  purchaseRequests: Array<{ requestNumber: string }>;
  items: Array<{ description: string; qtyOrdered: number; unitCost: number; part: { sku: string } | null }>;
};

export const PURCHASE_ORDER_TERMS = [
  "Please quote this purchase order number on your invoice and delivery note.",
  "Goods are accepted subject to inspection.",
  "Changes to price, quantity or delivery date need our written approval.",
];

export function purchaseOrderBody(order: PurchaseOrderRecord, currency: string, business: { name: string; address: string }): Body {
  const total = order.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0);
  return {
    title: "Purchase order",
    number: poNumber(order),
    statusMark: NOT_FINAL[order.status] ?? null,
    headline: { label: "Order value", value: formatMoney(total, currency) },
    parties: [
      supplierParty(order.supplier)!,
      {
        label: "Deliver to",
        name: business.name,
        lines: order.branch
          ? [order.branch.name, order.branch.address || business.address, order.branch.phone ?? ""]
          : [business.address],
      },
    ],
    details: [
      { label: "Date", value: date(order.orderedAt ?? order.createdAt) },
      { label: "Expected", value: date(order.expectedAt) },
      { label: "Currency", value: currency },
      { label: "Request", value: order.purchaseRequests.map((r) => r.requestNumber).join(", ") },
    ],
    columns: [
      { key: "qty", label: "Qty", width: "9%", align: "center" },
      { key: "rate", label: "Unit cost", width: "18%", muted: true },
      { key: "total", label: "Line total", width: "19%", strong: true },
    ],
    rows: order.items.map((item) => ({
      description: item.description,
      sub: item.part?.sku ? `SKU: ${item.part.sku}` : null,
      cells: {
        qty: String(item.qtyOrdered),
        rate: formatMoney(item.unitCost, currency),
        total: formatMoney(item.qtyOrdered * item.unitCost, currency),
      },
    })),
    emptyText: "No items on this order.",
    totals: [{ label: "Order total", value: formatMoney(total, currency), grand: true }],
    amountWords: total > 0 ? amountInWords(total, currency) : null,
    notes: [{ label: "Notes", text: order.notes ?? "" }],
    terms: PURCHASE_ORDER_TERMS,
    signatures: ["Authorised by", "Supplier acceptance"],
  };
}

// ── Goods received ─────────────────────────────────────────────────────────

export type GoodsReceivedRecord = {
  grnNumber: string;
  status: string;
  receivedAt: Date;
  note: string | null;
  supplier: Supplier;
  po: { id: string; reference: string | null; items: Array<{ id: string; qtyOrdered: number }> } | null;
  location: { name: string; code: string | null };
  createdBy: Person;
  items: Array<{ description: string; quantity: number; poItemId: string | null }>;
};

export function goodsReceivedBody(grn: GoodsReceivedRecord): Body {
  const ordered = new Map((grn.po?.items ?? []).map((item) => [item.id, item.qtyOrdered]));
  const received = grn.items.reduce((sum, item) => sum + item.quantity, 0);
  const location = `${grn.location.name}${grn.location.code ? ` (${grn.location.code})` : ""}`;
  return {
    title: "Goods received note",
    number: grn.grnNumber,
    statusMark: NOT_FINAL[grn.status] ?? null,
    headline: { label: "Received into", value: location, isText: true },
    parties: [supplierParty(grn.supplier)!],
    details: [
      { label: "Date received", value: date(grn.receivedAt) },
      { label: "Purchase order", value: grn.po ? poNumber(grn.po) : "" },
      { label: "Recorded by", value: person(grn.createdBy) },
    ],
    columns: [
      { key: "ordered", label: "Ordered", width: "14%", align: "center", muted: true },
      { key: "received", label: "Received", width: "14%", align: "center", strong: true },
    ],
    rows: grn.items.map((item) => {
      const qty = item.poItemId ? ordered.get(item.poItemId) : undefined;
      return {
        description: item.description,
        cells: { ordered: qty == null ? "" : String(qty), received: String(item.quantity) },
      };
    }),
    emptyText: "No items on this note.",
    totals: [{ label: "Units received", value: String(received), grand: true }],
    notes: [{ label: "Notes", text: grn.note ?? "" }],
    signatures: ["Received by", "Checked by"],
  };
}

// ── Supplier bill ──────────────────────────────────────────────────────────

export type SupplierBillRecord = {
  billNumber: string;
  supplierRef: string | null;
  status: string;
  currency: string | null;
  issuedAt: Date;
  dueAt: Date | null;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  /** The part of paidAmount settled by supplier credit notes. */
  creditedAmount?: number;
  notes: string | null;
  supplier: Supplier;
  po: { id: string; reference: string | null } | null;
  grn: { grnNumber: string } | null;
  items: Array<{ description: string; quantity: number; unitCost: number; lineTotal: number }>;
};

export function supplierBillBody(bill: SupplierBillRecord, currency: string): Body {
  const balance = Math.max(0, bill.totalAmount - bill.paidAmount);
  const settled = bill.status !== "DRAFT" && bill.status !== "CANCELLED"
    && (bill.status === "PAID" || (bill.totalAmount > 0 && balance === 0));
  return {
    title: "Supplier bill",
    number: bill.billNumber,
    paidStamp: settled ? "Paid" : null,
    statusMark: NOT_FINAL[bill.status] ?? null,
    headline: settled
      ? { label: "Amount paid", value: formatMoney(bill.paidAmount, currency) }
      : { label: "Balance due", value: formatMoney(balance, currency) },
    parties: [supplierParty(bill.supplier)!],
    details: [
      { label: "Supplier's number", value: bill.supplierRef ?? "" },
      { label: "Bill date", value: date(bill.issuedAt) },
      { label: "Due", value: date(bill.dueAt) },
      { label: "Purchase order", value: bill.po ? poNumber(bill.po) : "" },
      { label: "Goods received", value: bill.grn?.grnNumber ?? "" },
      { label: "Currency", value: currency },
    ],
    columns: [
      { key: "qty", label: "Qty", width: "9%", align: "center" },
      { key: "rate", label: "Unit cost", width: "18%", muted: true },
      { key: "total", label: "Line total", width: "19%", strong: true },
    ],
    rows: bill.items.map((item) => ({
      description: item.description,
      cells: {
        qty: String(item.quantity),
        rate: formatMoney(item.unitCost, currency),
        total: formatMoney(item.lineTotal, currency),
      },
    })),
    emptyText: "No items on this bill.",
    totals: [
      { label: "Sub total", value: formatMoney(bill.subtotal, currency) },
      ...(bill.taxAmount > 0 ? [{ label: "VAT", value: formatMoney(bill.taxAmount, currency) }] : []),
      { label: "Total", value: formatMoney(bill.totalAmount, currency) },
      { label: "Paid", value: formatMoney(bill.paidAmount - (bill.creditedAmount ?? 0), currency) },
      ...((bill.creditedAmount ?? 0) > 0 ? [{ label: "Credited", value: formatMoney(bill.creditedAmount ?? 0, currency) }] : []),
      { label: "Balance due", value: formatMoney(balance, currency), grand: true },
    ],
    amountWords: bill.totalAmount > 0 ? amountInWords(bill.totalAmount, currency) : null,
    notes: [{ label: "Notes", text: bill.notes ?? "" }],
    signatures: ["Prepared by", "Approved for payment"],
  };
}

// ── Supplier credit note ───────────────────────────────────────────────────

export type SupplierCreditRecord = {
  creditNumber: string;
  supplierRef: string | null;
  issuedAt: Date;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  usedAmount: number;
  reason: string | null;
  supplier: Supplier;
  bill: { billNumber: string } | null;
  items: Array<{ description: string; quantity: number; unitCost: number; lineTotal: number; partId: string | null }>;
};

export function supplierCreditBody(credit: SupplierCreditRecord, currency: string): Body {
  const left = Math.max(0, credit.totalAmount - credit.usedAmount);
  return {
    title: "Supplier credit note",
    number: credit.creditNumber,
    paidStamp: null,
    statusMark: null,
    headline: { label: "Credit total", value: formatMoney(credit.totalAmount, currency) },
    parties: [supplierParty(credit.supplier)!],
    details: [
      { label: "Supplier's number", value: credit.supplierRef ?? "" },
      { label: "Date", value: date(credit.issuedAt) },
      { label: "Bill", value: credit.bill?.billNumber ?? "" },
      { label: "Currency", value: currency },
    ],
    columns: [
      { key: "qty", label: "Qty", width: "9%", align: "center" },
      { key: "rate", label: "Unit cost", width: "18%", muted: true },
      { key: "total", label: "Line total", width: "19%", strong: true },
    ],
    rows: credit.items.map((item) => ({
      description: item.partId ? `${item.description} (returned)` : item.description,
      cells: {
        qty: String(item.quantity),
        rate: formatMoney(item.unitCost, currency),
        total: formatMoney(item.lineTotal, currency),
      },
    })),
    emptyText: "Nothing on this credit note.",
    totals: [
      { label: "Sub total", value: formatMoney(credit.subtotal, currency) },
      ...(credit.taxAmount > 0 ? [{ label: "VAT", value: formatMoney(credit.taxAmount, currency) }] : []),
      { label: "Total", value: formatMoney(credit.totalAmount, currency) },
      { label: "Used", value: formatMoney(credit.usedAmount, currency) },
      { label: "Credit left", value: formatMoney(left, currency), grand: true },
    ],
    amountWords: credit.totalAmount > 0 ? amountInWords(credit.totalAmount, currency) : null,
    notes: [{ label: "Reason", text: credit.reason ?? "" }],
    signatures: ["Prepared by", "Approved by"],
  };
}

// ── Lookup and render ──────────────────────────────────────────────────────

const SUPPLIER_SELECT = { name: true, contactName: true, email: true, phone: true, address: true, tin: true } as const;

async function loadBody(
  kind: PurchasingKind,
  id: string,
  orgId: string,
  branch: { branchId?: string },
  baseCurrency: string,
  business: { name: string; address: string },
): Promise<Body | null> {
  const where = { id, orgId, ...branch };
  if (kind === "purchase-request") {
    const request = await prisma.purchaseRequest.findFirst({
      where,
      include: {
        supplier: { select: SUPPLIER_SELECT },
        requestedBy: { select: { name: true, email: true } },
        reviewedBy: { select: { name: true, email: true } },
        convertedPo: { select: { id: true, reference: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    return request ? purchaseRequestBody(request, baseCurrency) : null;
  }
  if (kind === "purchase-order") {
    const order = await prisma.purchaseOrder.findFirst({
      where,
      include: {
        supplier: { select: SUPPLIER_SELECT },
        branch: { select: { name: true, address: true, phone: true } },
        items: { orderBy: { createdAt: "asc" }, include: { part: { select: { sku: true } } } },
        purchaseRequests: { select: { requestNumber: true } },
      },
    });
    return order ? purchaseOrderBody(order, normalizeCurrency(order.currency, baseCurrency), business) : null;
  }
  if (kind === "goods-received") {
    const grn = await prisma.goodsReceived.findFirst({
      where,
      include: {
        supplier: { select: SUPPLIER_SELECT },
        po: { select: { id: true, reference: true, items: { select: { id: true, qtyOrdered: true } } } },
        location: { select: { name: true, code: true } },
        createdBy: { select: { name: true, email: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    return grn ? goodsReceivedBody(grn) : null;
  }
  if (kind === "supplier-credit") {
    const credit = await prisma.supplierCredit.findFirst({
      where: { id, orgId, ...branch },
      include: {
        supplier: { select: SUPPLIER_SELECT },
        bill: { select: { billNumber: true } },
        items: { orderBy: { createdAt: "asc" } },
      },
    });
    return credit ? supplierCreditBody(credit, normalizeCurrency(credit.currency, baseCurrency)) : null;
  }
  const bill = await prisma.supplierBill.findFirst({
    where,
    include: {
      supplier: { select: SUPPLIER_SELECT },
      po: { select: { id: true, reference: true } },
      grn: { select: { grnNumber: true } },
      items: { orderBy: { createdAt: "asc" } },
    },
  });
  return bill ? supplierBillBody(bill, normalizeCurrency(bill.currency, baseCurrency)) : null;
}

export function purchasingFilename(kind: PurchasingKind, number: string): string {
  return safePdfFilename(`${kind}-${number}.pdf`);
}

export async function renderPurchasingPdf(input: {
  kind: PurchasingKind;
  id: string;
  orgId: string;
  /** The caller's branch condition, from `branchWhere(user)`. */
  branch: { branchId?: string };
  baseCurrency: string;
  /** Printed when the business has set no company name in Branding. */
  orgName?: string | null;
}): Promise<DocumentPdfResult> {
  const { kind, id, orgId, branch, baseCurrency } = input;
  const branding = await getDocumentBrandingSettings(orgId);
  const companyName = branding.companyName?.trim() || input.orgName?.trim() || "";
  const address = [branding.companyAddressLine1, branding.companyAddressLine2].map((l) => l?.trim()).filter(Boolean).join(", ");

  const body = await loadBody(kind, id, orgId, branch, baseCurrency, { name: companyName, address });
  if (!body) return { ok: false, status: 404, error: "Not found" };

  const logoUrl = await resolveInvoiceLogo(orgId).catch(() => undefined);
  const element = createElement(PurchasingDocument, {
    ...body,
    branding: { ...branding, companyName, companyLogoUrl: logoUrl ?? null },
  });
  const pdf = await renderToBuffer(element as never);
  return { ok: true, buffer: Buffer.from(pdf), filename: purchasingFilename(kind, body.number) };
}
