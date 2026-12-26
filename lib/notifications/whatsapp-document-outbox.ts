import { clientSenderForOrg } from "@/lib/notifications/sender";
import { safePdfFilename } from "@/lib/pdf/pdf-response";

import { generateAssessmentBuffer } from "@/lib/pdf/generate-assessment";
import { generateInvoiceBuffer } from "@/lib/pdf/generate-invoice";
import { generateJobCardBuffer } from "@/lib/pdf/generate-job-card";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { issueJobQuotation } from "@/lib/commercial/job-quotation";
import { messageProviders, type PdfTemplate } from "@/lib/notifications/providers";
import { prisma } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

export const WHATSAPP_PDF_DOCUMENT_KEY = "WHATSAPP_PDF_DOCUMENT";

export type WhatsAppDocumentKind = "quotation" | "invoice" | "job_card" | "assessment";

export type WhatsAppDocumentVars = {
  documentKind: WhatsAppDocumentKind;
  filename: string;
  caption: string;
  staffName: string;
  staffRole: string;
  staffUserId: string;
  stampQuotedAt?: boolean;
  auditAction?: string;
  auditDetail?: Record<string, string>;
};

export function parseWhatsAppDocumentVars(raw: string | null | undefined): WhatsAppDocumentVars | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WhatsAppDocumentVars>;
    if (
      !parsed.documentKind ||
      !parsed.filename ||
      !parsed.caption ||
      !parsed.staffName ||
      !parsed.staffRole ||
      !parsed.staffUserId
    ) {
      return null;
    }
    if (!["quotation", "invoice", "job_card", "assessment"].includes(parsed.documentKind)) return null;
    return parsed as WhatsAppDocumentVars;
  } catch {
    return null;
  }
}

export function isWhatsAppPdfDocumentRow(row: { channel: string; templateKey: string | null }) {
  return row.channel === "WHATSAPP" && row.templateKey === WHATSAPP_PDF_DOCUMENT_KEY;
}

export function isEmailPdfDocumentRow(row: { channel: string; templateKey: string | null }) {
  return row.channel === "EMAIL" && row.templateKey === WHATSAPP_PDF_DOCUMENT_KEY;
}

async function generateDocumentBuffer(
  jobId: string,
  orgId: string | null | undefined,
  vars: WhatsAppDocumentVars,
): Promise<{ ok: true; buffer: Buffer; filename: string } | { ok: false; error: string }> {
  const expectedOrgId = orgId ?? undefined;

  switch (vars.documentKind) {
    case "quotation": {
      if (vars.stampQuotedAt && expectedOrgId) {
        const issued = await issueJobQuotation({ orgId: expectedOrgId, jobId, actorUserId: vars.staffUserId });
        if (!issued.ok) return issued;
      }
      const result = await generateQuotationBuffer(jobId, vars.staffName, vars.staffRole, expectedOrgId);
      if (!result.ok) return result;
      return { ok: true, buffer: result.buffer, filename: result.filename };
    }
    case "invoice": {
      // Rendering only: the send that queued this row issued the invoice.
      const result = await generateInvoiceBuffer(jobId, vars.staffName, vars.staffRole, expectedOrgId);
      if (!result.ok) return result;
      return { ok: true, buffer: result.buffer, filename: result.filename };
    }
    case "job_card": {
      const result = await generateJobCardBuffer(
        jobId,
        vars.staffName,
        vars.staffRole,
        vars.staffUserId,
        expectedOrgId,
      );
      if (!result.ok) return result;
      return { ok: true, buffer: result.buffer, filename: result.filename };
    }
    case "assessment": {
      // Client-facing send: only a published (client-visible) report may go out.
      const result = await generateAssessmentBuffer({
        orgId: expectedOrgId ?? "",
        jobId,
        requireClientVisible: true,
      });
      if (!result.ok) return result;
      return { ok: true, buffer: result.buffer, filename: result.filename };
    }
    default:
      return { ok: false, error: "Unknown document kind" };
  }
}

/** The approved message a PDF row goes as, or null when it goes with a plain caption. */
export function pdfTemplateOf(row: { metaTemplateName?: string | null; metaTemplateLanguage?: string | null; metaTemplateVars?: string | null }): PdfTemplate | null {
  if (!row.metaTemplateName) return null;
  let params: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.metaTemplateVars ?? "[]");
    if (Array.isArray(parsed)) params = parsed.map(String);
  } catch {
    // Sent with no values: Meta then refuses it and the row says why.
  }
  return { name: row.metaTemplateName, language: row.metaTemplateLanguage ?? "en", params };
}

type DocumentDeliveryResult = {
  success: boolean;
  messageId?: string;
  error?: string;
  errorCode?: string;
};

export async function deliverWhatsAppPdfDocument(row: {
  id: string;
  orgId: string;
  jobId: string | null;
  to: string;
  templateVars: string | null;
  metaTemplateName?: string | null;
  metaTemplateLanguage?: string | null;
  metaTemplateVars?: string | null;
}): Promise<DocumentDeliveryResult> {
  if (!row.jobId) {
    return { success: false, error: "Missing jobId for PDF document delivery" };
  }

  const vars = parseWhatsAppDocumentVars(row.templateVars);
  if (!vars) {
    return { success: false, error: "Invalid PDF document metadata" };
  }

  const generated = await generateDocumentBuffer(row.jobId, row.orgId, vars);
  if (!generated.ok) {
    return { success: false, error: generated.error };
  }

  const cfg = await messageProviders().whatsappConfigFor(row.orgId ?? undefined);
  if (!cfg) {
    return { success: false, error: "WhatsApp not configured", errorCode: "NOT_CONFIGURED" };
  }

  const send = await messageProviders().sendWhatsAppPdf(
    row.to,
    { filename: safePdfFilename(vars.filename || generated.filename), content: generated.buffer },
    vars.caption,
    cfg,
    pdfTemplateOf(row),
  );
  if (!send.success) {
    return {
      success: false,
      error: send.error ?? "Document send failed",
      errorCode: send.errorCode,
    };
  }

  if (vars.auditAction && vars.staffUserId) {
    await jobHistoryWrite(prisma, { jobId: row.jobId, userId: vars.staffUserId, action: vars.auditAction, detail: JSON.stringify({ ...vars.auditDetail, messageId: send.messageId }), orgId: row.orgId }).catch(() => null);
  }

  return { success: true, messageId: send.messageId };
}

/**
 * Email counterpart to {@link deliverWhatsAppPdfDocument}: regenerates the same
 * branded PDF and sends it as an attachment (Resend). The client gets the actual
 * document, so it works even though the staff PDF routes are not client-reachable.
 */
export async function deliverEmailPdfDocument(row: {
  id: string;
  orgId: string;
  jobId: string | null;
  to: string;
  subject: string | null;
  body: string | null;
  templateVars: string | null;
}): Promise<DocumentDeliveryResult> {
  if (!row.jobId) {
    return { success: false, error: "Missing jobId for PDF document delivery" };
  }
  const vars = parseWhatsAppDocumentVars(row.templateVars);
  if (!vars) {
    return { success: false, error: "Invalid PDF document metadata" };
  }

  const generated = await generateDocumentBuffer(row.jobId, row.orgId, vars);
  if (!generated.ok) {
    return { success: false, error: generated.error };
  }

  const sent = await messageProviders().sendEmail({
    to: row.to,
    subject: row.subject || vars.caption,
    text: row.body || vars.caption,
    attachments: [{ filename: safePdfFilename(vars.filename || generated.filename), content: generated.buffer }],
    from: await clientSenderForOrg(row.orgId),
  });
  if (!sent.success) {
    return { success: false, error: sent.error ?? "Email send failed", errorCode: "EMAIL_ERROR" };
  }

  if (vars.auditAction && vars.staffUserId) {
    await jobHistoryWrite(prisma, { jobId: row.jobId, userId: vars.staffUserId, action: vars.auditAction, detail: JSON.stringify({ ...vars.auditDetail, messageId: sent.messageId, channel: "email" }), orgId: row.orgId }).catch(() => null);
  }

  return { success: true, messageId: sent.messageId };
}
