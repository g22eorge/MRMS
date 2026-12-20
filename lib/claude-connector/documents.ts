import { DOCUMENT_LINK_DAYS, documentLinkToken, documentLinkUrl, isShareableKind } from "@/lib/documents/share-link";
import type { Db } from "@/lib/prisma";

import { ToolFileResult, ToolInputError, type ToolDef } from "./tools-shared";

/**
 * Care's documents for the Claude connector: `list_documents` finds them and
 * `get_document` hands one back as its PDF, the same file staff download.
 *
 * Read only. A document is rendered as it stands and nothing is issued: a
 * repair quotation or repair invoice that care has not numbered yet is refused,
 * because the staff download would number it, and a repair report must have
 * been published for the client first. Renderers load on first use, so the
 * connector's other tools do not pull in the PDF library.
 */

export const DOCUMENT_KINDS = [
  "quotation",
  "invoice",
  "delivery_note",
  "repair_quotation",
  "repair_invoice",
  "repair_report",
  "job_card",
  "payment_receipt",
  "sale_receipt",
  "credit_note",
  "refund",
  "client_statement",
  "purchase_request",
  "purchase_order",
  "goods_received",
  "supplier_bill",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** What each kind is called on the page, for answers and the tool description. */
export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  quotation: "Quotation (sales or repair quotation record)",
  invoice: "Invoice",
  delivery_note: "Delivery note",
  repair_quotation: "Repair quotation of a job",
  repair_invoice: "Repair invoice of a job",
  repair_report: "Hardware Assessment and Repair Report of a job (published reports only)",
  job_card: "Job card",
  payment_receipt: "Payment receipt",
  sale_receipt: "Point of sale receipt",
  credit_note: "Credit note",
  refund: "Refund",
  client_statement: "Client statement of account",
  purchase_request: "Purchase request",
  purchase_order: "Purchase order",
  goods_received: "Goods received note",
  supplier_bill: "Supplier bill",
};

const JOB_KINDS: readonly DocumentKind[] = ["repair_quotation", "repair_invoice", "repair_report", "job_card"];
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

const num = (v: unknown) => (v == null ? null : Number(v));
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function isDocumentKind(value: string): value is DocumentKind {
  return (DOCUMENT_KINDS as readonly string[]).includes(value);
}

function kindOf(args: Record<string, unknown>): DocumentKind {
  const raw = typeof args.kind === "string" ? args.kind.trim().toLowerCase() : "";
  if (!(DOCUMENT_KINDS as readonly string[]).includes(raw)) {
    throw new ToolInputError(`kind must be one of ${DOCUMENT_KINDS.join(", ")}`);
  }
  return raw as DocumentKind;
}

function refOf(args: Record<string, unknown>): string {
  const ref = typeof args.ref === "string" ? args.ref.trim().slice(0, 120) : "";
  if (!ref) throw new ToolInputError("ref is required: the document's number or id");
  return ref;
}

/** The record id behind a document number or id, inside the connector's org only. */
export async function resolveDocumentId(db: Db, orgId: string, kind: DocumentKind, ref: string): Promise<string | null> {
  const select = { id: true } as const;
  if (JOB_KINDS.includes(kind)) {
    return (await db.job.findFirst({ where: { orgId, OR: [{ id: ref }, { jobNumber: ref }] }, select }))?.id ?? null;
  }
  switch (kind) {
    case "quotation":
      return (await db.quotation.findFirst({ where: { orgId, OR: [{ id: ref }, { quoteNumber: ref }] }, select }))?.id ?? null;
    case "invoice":
      return (await db.invoice.findFirst({ where: { orgId, OR: [{ id: ref }, { invoiceNumber: ref }] }, select }))?.id ?? null;
    case "delivery_note":
      return (await db.deliveryNote.findFirst({ where: { orgId, OR: [{ id: ref }, { deliveryNoteNumber: ref }] }, select }))?.id ?? null;
    case "payment_receipt": {
      const byId = await db.payment.findFirst({ where: { orgId, id: ref }, select });
      if (byId) return byId.id;
      return (await db.receipt.findFirst({ where: { orgId, receiptNumber: ref }, select: { paymentId: true } }))?.paymentId ?? null;
    }
    case "sale_receipt":
      return (await db.sale.findFirst({ where: { orgId, OR: [{ id: ref }, { saleNumber: ref }] }, select }))?.id ?? null;
    case "credit_note":
      return (await db.creditNote.findFirst({ where: { orgId, OR: [{ id: ref }, { creditNoteNumber: ref }] }, select }))?.id ?? null;
    case "refund":
      return (await db.refund.findFirst({ where: { orgId, OR: [{ id: ref }, { refundNumber: ref }] }, select }))?.id ?? null;
    case "client_statement":
      return (await db.client.findFirst({ where: { orgId, OR: [{ id: ref }, { accountNumber: ref }, { phone: ref }] }, select }))?.id ?? null;
    case "purchase_request":
      return (await db.purchaseRequest.findFirst({ where: { orgId, OR: [{ id: ref }, { requestNumber: ref }] }, select }))?.id ?? null;
    case "purchase_order":
      return (await db.purchaseOrder.findFirst({ where: { orgId, OR: [{ id: ref }, { reference: ref }] }, select }))?.id ?? null;
    case "goods_received":
      return (await db.goodsReceived.findFirst({ where: { orgId, OR: [{ id: ref }, { grnNumber: ref }] }, select }))?.id ?? null;
    case "supplier_bill":
      return (await db.supplierBill.findFirst({ where: { orgId, OR: [{ id: ref }, { billNumber: ref }] }, select }))?.id ?? null;
    default:
      return null;
  }
}

export type Rendered = { ok: true; buffer: Buffer; filename: string } | { ok: false; error: string };

/**
 * One document's PDF, by kind and record id, inside one org. Shared by
 * get_document and the client link (app/doc/[token]). `preparedBy` is the name
 * printed as preparer on repair quotations, repair invoices and job cards.
 */
export function renderCareDocument(db: Db, orgId: string, kind: DocumentKind, id: string, preparedBy: string): Promise<Rendered> {
  return renderDocument(db, orgId, kind, id, { name: preparedBy, role: "ADMIN" });
}

/** Renders one document with the renderer the staff download uses. */
async function renderDocument(
  db: Db,
  orgId: string,
  kind: DocumentKind,
  id: string,
  preparedBy: { name: string; role: string },
): Promise<Rendered> {
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { name: true, baseCurrency: true } });
  const baseCurrency = org?.baseCurrency ?? "UGX";
  const fail = (error: string): Rendered => ({ ok: false, error });

  switch (kind) {
    case "quotation": {
      const { renderQuotationPdf } = await import("@/lib/pdf/document-renderers");
      const r = await renderQuotationPdf(orgId, id);
      return r.ok ? r : fail(r.error);
    }
    case "invoice": {
      const { renderInvoicePdf } = await import("@/lib/pdf/document-renderers");
      const r = await renderInvoicePdf(orgId, id);
      return r.ok ? r : fail(r.error);
    }
    case "delivery_note": {
      const { renderDeliveryNotePdf } = await import("@/lib/pdf/document-renderers");
      const r = await renderDeliveryNotePdf(orgId, id);
      return r.ok ? r : fail(r.error);
    }
    case "repair_quotation": {
      // The staff download numbers a quotation; the connector never does.
      const job = await db.job.findFirst({ where: { id, orgId }, select: { quotationNumber: true, quotedAt: true } });
      if (!job?.quotationNumber || !job.quotedAt) return fail("This job's quotation has not been issued in care yet. Issue it in care first.");
      const { generateQuotationBuffer } = await import("@/lib/pdf/generate-quotation");
      const r = await generateQuotationBuffer(id, preparedBy.name, preparedBy.role, orgId);
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "repair_invoice": {
      const job = await db.job.findFirst({ where: { id, orgId }, select: { invoiceNumber: true } });
      if (!job?.invoiceNumber) return fail("This job's invoice has not been issued in care yet. Issue it in care first.");
      const { generateInvoiceBuffer } = await import("@/lib/pdf/generate-invoice");
      const r = await generateInvoiceBuffer(id, preparedBy.name, preparedBy.role, orgId);
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "repair_report": {
      // Only a report staff have published for the client, as on the portal.
      const { generateAssessmentBuffer } = await import("@/lib/pdf/generate-assessment");
      const r = await generateAssessmentBuffer({ orgId, jobId: id, requireClientVisible: true });
      return r.ok ? r : fail(r.error);
    }
    case "job_card": {
      const { generateJobCardBuffer } = await import("@/lib/pdf/generate-job-card");
      const r = await generateJobCardBuffer(id, preparedBy.name, preparedBy.role, undefined, orgId, { logAudit: false, showPrices: true });
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "payment_receipt": {
      const { renderPaymentReceiptPdf } = await import("@/lib/pdf/render-payment-receipt");
      const r = await renderPaymentReceiptPdf(orgId, id, { baseCurrency, receivedByFallback: null });
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "sale_receipt": {
      const { renderSaleReceiptPdf } = await import("@/lib/pdf/render-sale-receipt");
      const r = await renderSaleReceiptPdf(orgId, id);
      return r.ok ? r : fail(r.error);
    }
    case "credit_note": {
      const { renderCreditNotePdf } = await import("@/lib/pdf/render-credit-note");
      const r = await renderCreditNotePdf(orgId, id);
      return r.ok ? r : fail(r.error);
    }
    case "refund": {
      const { renderRefundPdf } = await import("@/lib/pdf/render-refund");
      const r = await renderRefundPdf(orgId, id);
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "client_statement": {
      const { generateStatementBuffer } = await import("@/lib/pdf/generate-statement");
      const r = await generateStatementBuffer(orgId, id, baseCurrency, null);
      return r.ok ? { ok: true, buffer: r.buffer, filename: r.filename } : fail(r.error);
    }
    case "purchase_request":
    case "purchase_order":
    case "goods_received":
    case "supplier_bill": {
      const { renderPurchasingPdf } = await import("@/lib/pdf/generate-purchasing");
      const purchasingKind = ({
        purchase_request: "purchase-request",
        purchase_order: "purchase-order",
        goods_received: "goods-received",
        supplier_bill: "supplier-bill",
      } as const)[kind];
      const r = await renderPurchasingPdf({ kind: purchasingKind, id, orgId, branch: {}, baseCurrency, orgName: org?.name ?? null });
      return r.ok ? r : fail(r.error);
    }
  }
}

export function documentTools(connectorActor: (db: Db, orgId: string) => Promise<{ id: string; name: string | null; role?: string }>): ToolDef[] {
  const getDocument: ToolDef = {
    name: "get_document",
    description:
      "Get one of care's documents as its PDF, the same file staff download, to attach to an email. kind is one of: " +
      DOCUMENT_KINDS.map((k) => `${k} (${DOCUMENT_LABELS[k]})`).join("; ") +
      ". ref is the document's number (for example an invoice or receipt number), or its id; for repair_quotation, repair_invoice, repair_report and job_card it is the job number or id; for client_statement the client's id, account number or phone. " +
      "Read only: a repair quotation or invoice that care has not issued yet is refused, and a repair report must be published for the client first. " +
      "prepared_by is the name printed as preparer on a repair quotation, repair invoice or job card. " +
      `share_link true returns, instead of the file, a link the client can tap to open the PDF with no sign-in, for example in a WhatsApp message; it works for ${DOCUMENT_LINK_DAYS} days.`,
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: DOCUMENT_KINDS },
        ref: { type: "string" },
        prepared_by: { type: "string", description: "Name printed as preparer on repair quotations, repair invoices and job cards. Defaults to care's administrator." },
        share_link: { type: "boolean", description: `Return a link the client can open with no sign-in, valid for ${DOCUMENT_LINK_DAYS} days, instead of the file.` },
      },
      required: ["kind", "ref"],
    },
    readOnly: true,
    async run(args, { orgId, db }) {
      const kind = kindOf(args);
      const ref = refOf(args);
      const id = await resolveDocumentId(db, orgId, kind, ref);
      if (!id) throw new ToolInputError(`No ${DOCUMENT_LABELS[kind].toLowerCase()} matches ${ref}.`);
      const preparedName = typeof args.prepared_by === "string" && args.prepared_by.trim() ? args.prepared_by.trim().slice(0, 80) : null;
      const actor = preparedName ? null : await connectorActor(db, orgId);
      const preparer = preparedName ?? actor?.name ?? "";
      // Rendered even for a link, so a document that cannot be sent is refused now, not when the client taps.
      const rendered = await renderCareDocument(db, orgId, kind, id, preparer);
      if (!rendered.ok) throw new ToolInputError(rendered.error);
      if (args.share_link === true) {
        if (!isShareableKind(kind)) throw new ToolInputError(`A ${DOCUMENT_LABELS[kind].toLowerCase()} is internal, so care does not make a link for it. Send the file instead.`);
        const { token, expiresAt } = documentLinkToken({ orgId, kind, id, preparedBy: preparer });
        const link = documentLinkUrl(orgId, token);
        if (!link) throw new ToolInputError("Care has no web address configured, so it cannot make a link.");
        return { kind, ref, filename: rendered.filename, link, linkWorksUntil: expiresAt.toISOString().slice(0, 10) };
      }
      if (rendered.buffer.length > MAX_DOCUMENT_BYTES) throw new ToolInputError("This document is too large to hand over here.");
      return new ToolFileResult(
        { kind, ref, filename: rendered.filename, sizeBytes: rendered.buffer.length, mimeType: "application/pdf" },
        { filename: rendered.filename, mimeType: "application/pdf", data: rendered.buffer },
      );
    },
  };

  const listDocuments: ToolDef = {
    name: "list_documents",
    description:
      "List care's documents of one kind, newest first, with each one's number, date, customer or supplier and amount, to find the ref for get_document. " +
      "Kinds: invoice, delivery_note, payment_receipt, sale_receipt, credit_note, refund, purchase_request, purchase_order, goods_received, supplier_bill. " +
      "For quotations use list_quotations, for repair documents list_jobs. search matches the number or the customer or supplier name.",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["invoice", "delivery_note", "payment_receipt", "sale_receipt", "credit_note", "refund", "purchase_request", "purchase_order", "goods_received", "supplier_bill"],
        },
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      required: ["kind"],
    },
    readOnly: true,
    async run(args, { orgId, db }) {
      const kind = kindOf(args);
      const search = typeof args.search === "string" && args.search.trim() ? args.search.trim().slice(0, 100) : null;
      const n = Number(args.limit ?? 30);
      const take = Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 100) : 30;
      const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
      const clientName = search ? { client: { fullName: like(search) } } : null;
      const supplierName = search ? { supplier: { name: like(search) } } : null;

      switch (kind) {
        case "invoice": {
          const rows = await db.invoice.findMany({
            where: { orgId, ...(search ? { OR: [{ invoiceNumber: like(search) }, { customerName: like(search) }, clientName!] } : {}) },
            orderBy: { issuedAt: "desc" }, take,
            select: { invoiceNumber: true, issuedAt: true, status: true, totalAmount: true, currency: true, customerName: true, client: { select: { fullName: true } } },
          });
          return rows.map((r) => ({ ref: r.invoiceNumber, date: day(r.issuedAt), status: r.status, customer: r.customerName ?? r.client?.fullName ?? null, total: num(r.totalAmount), currency: r.currency }));
        }
        case "delivery_note": {
          const rows = await db.deliveryNote.findMany({
            where: { orgId, ...(search ? { deliveryNoteNumber: like(search) } : {}) },
            orderBy: { deliveredAt: "desc" }, take,
            select: { deliveryNoteNumber: true, deliveredAt: true, invoice: { select: { invoiceNumber: true } }, sale: { select: { saleNumber: true } } },
          });
          return rows.map((r) => ({ ref: r.deliveryNoteNumber, date: day(r.deliveredAt), for: r.invoice?.invoiceNumber ?? r.sale?.saleNumber ?? null }));
        }
        case "payment_receipt": {
          const rows = await db.receipt.findMany({
            where: { orgId, paymentId: { not: null }, ...(search ? { receiptNumber: like(search) } : {}) },
            orderBy: { issuedAt: "desc" }, take,
            select: { receiptNumber: true, payment: { select: { amount: true, currency: true, receivedAt: true, invoice: { select: { invoiceNumber: true } }, sale: { select: { saleNumber: true } } } } },
          });
          return rows.map((r) => ({
            ref: r.receiptNumber, date: day(r.payment?.receivedAt), amount: num(r.payment?.amount), currency: r.payment?.currency ?? null,
            for: r.payment?.invoice?.invoiceNumber ?? r.payment?.sale?.saleNumber ?? null,
          }));
        }
        case "sale_receipt": {
          const rows = await db.sale.findMany({
            where: { orgId, ...(search ? { OR: [{ saleNumber: like(search) }, { name: like(search) }, clientName!] } : {}) },
            orderBy: { createdAt: "desc" }, take,
            select: { saleNumber: true, createdAt: true, status: true, totalAmount: true, currency: true, name: true, client: { select: { fullName: true } } },
          });
          return rows.map((r) => ({ ref: r.saleNumber, date: day(r.createdAt), status: r.status, customer: r.client?.fullName ?? r.name ?? null, total: num(r.totalAmount), currency: r.currency }));
        }
        case "credit_note": {
          const rows = await db.creditNote.findMany({
            where: { orgId, ...(search ? { creditNoteNumber: like(search) } : {}) },
            orderBy: { issuedAt: "desc" }, take,
            select: { creditNoteNumber: true, issuedAt: true, totalAmount: true, currency: true, invoice: { select: { invoiceNumber: true } }, sale: { select: { saleNumber: true } } },
          });
          return rows.map((r) => ({ ref: r.creditNoteNumber, date: day(r.issuedAt), total: num(r.totalAmount), currency: r.currency, for: r.invoice?.invoiceNumber ?? r.sale?.saleNumber ?? null }));
        }
        case "refund": {
          const rows = await db.refund.findMany({
            where: { orgId, ...(search ? { refundNumber: like(search) } : {}) },
            orderBy: { refundedAt: "desc" }, take,
            select: { id: true, refundNumber: true, refundedAt: true, amount: true, currency: true, invoice: { select: { invoiceNumber: true } }, sale: { select: { saleNumber: true } } },
          });
          return rows.map((r) => ({ ref: r.refundNumber ?? r.id, date: day(r.refundedAt), amount: num(r.amount), currency: r.currency, for: r.invoice?.invoiceNumber ?? r.sale?.saleNumber ?? null }));
        }
        case "purchase_request": {
          const rows = await db.purchaseRequest.findMany({
            where: { orgId, ...(search ? { OR: [{ requestNumber: like(search) }, supplierName!] } : {}) },
            orderBy: { createdAt: "desc" }, take,
            select: { requestNumber: true, createdAt: true, status: true, supplier: { select: { name: true } } },
          });
          return rows.map((r) => ({ ref: r.requestNumber, date: day(r.createdAt), status: r.status, supplier: r.supplier?.name ?? null }));
        }
        case "purchase_order": {
          const rows = await db.purchaseOrder.findMany({
            where: { orgId, ...(search ? { OR: [{ reference: like(search) }, supplierName!] } : {}) },
            orderBy: { createdAt: "desc" }, take,
            select: { id: true, reference: true, createdAt: true, status: true, currency: true, supplier: { select: { name: true } } },
          });
          return rows.map((r) => ({ ref: r.reference ?? r.id, date: day(r.createdAt), status: r.status, supplier: r.supplier.name, currency: r.currency }));
        }
        case "goods_received": {
          const rows = await db.goodsReceived.findMany({
            where: { orgId, ...(search ? { OR: [{ grnNumber: like(search) }, supplierName!] } : {}) },
            orderBy: { receivedAt: "desc" }, take,
            select: { grnNumber: true, receivedAt: true, status: true, supplier: { select: { name: true } } },
          });
          return rows.map((r) => ({ ref: r.grnNumber, date: day(r.receivedAt), status: r.status, supplier: r.supplier.name }));
        }
        case "supplier_bill": {
          const rows = await db.supplierBill.findMany({
            where: { orgId, ...(search ? { OR: [{ billNumber: like(search) }, supplierName!] } : {}) },
            orderBy: { issuedAt: "desc" }, take,
            select: { billNumber: true, issuedAt: true, status: true, totalAmount: true, currency: true, supplier: { select: { name: true } } },
          });
          return rows.map((r) => ({ ref: r.billNumber, date: day(r.issuedAt), status: r.status, supplier: r.supplier.name, total: num(r.totalAmount), currency: r.currency }));
        }
        default:
          throw new ToolInputError("For quotations use list_quotations, for repair documents list_jobs, for clients list_unpaid_invoices.");
      }
    },
  };

  return [listDocuments, getDocument];
}
