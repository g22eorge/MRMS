import type { ReactElement } from "react";

import { emailIsConfigured, sendEmail } from "@/lib/notifications/email";
import { getAtConfig, sendSms } from "@/lib/notifications/sms";
import { getOrgWhatsAppConfig } from "@/lib/org-whatsapp-config";
import {
  getWhatsAppConfigForOrg,
  sendCustomWhatsAppMessage,
  sendWhatsAppDocument,
  sendWhatsAppTemplateMessage,
  uploadWhatsAppMedia,
  type WhatsAppConfig,
} from "@/lib/notifications/whatsapp";

/**
 * The message providers the outbox sends through: WhatsApp (Meta Cloud API)
 * and email (Resend). Issue #13.
 *
 * The outbox decides what to send, when, and what to record; a provider only
 * carries a message and answers with one result shape. Production uses
 * metaAndResend. Tests swap in an in-memory adapter with
 * setMessageProvidersForTests, instead of replacing the provider modules with
 * process-wide module mocks.
 */

export type ProviderResult = { success: boolean; messageId?: string; error?: string; errorCode?: string };

export type EmailMessage = {
  to: string | string[];
  subject: string;
  text: string;
  react?: ReactElement;
  from?: string;
  attachments?: { filename: string; content: Buffer }[];
};

/** An approved message that carries a PDF. */
export type PdfTemplate = { name: string; language: string; params: string[] };

export interface MessageProviders {
  /** The org's WhatsApp account, or null when it is not set up. */
  whatsappConfigFor(orgId?: string): Promise<WhatsAppConfig | null>;
  sendWhatsAppText(to: string, body: string, cfg: WhatsAppConfig | undefined): Promise<ProviderResult>;
  sendWhatsAppTemplate(to: string, name: string, language: string, params: string[], cfg: WhatsAppConfig | undefined): Promise<ProviderResult>;
  /**
   * Upload a PDF and send it as a document, with the caption under it. With a
   * template, it goes as that approved message with the PDF on top instead.
   */
  sendWhatsAppPdf(to: string, file: { filename: string; content: Buffer }, caption: string, cfg: WhatsAppConfig, template?: PdfTemplate | null): Promise<ProviderResult>;
  emailConfigured(): boolean;
  sendEmail(message: EmailMessage): Promise<ProviderResult>;
  /** One SMS through the org's sender, counted against its allowance. */
  sendSms(to: string, body: string, orgId: string): Promise<ProviderResult>;
}

export const metaAndResend: MessageProviders = {
  whatsappConfigFor: (orgId) => getWhatsAppConfigForOrg(orgId),
  sendWhatsAppText: (to, body, cfg) => sendCustomWhatsAppMessage(to, body, cfg),
  sendWhatsAppTemplate: (to, name, language, params, cfg) => sendWhatsAppTemplateMessage(to, name, language, params, cfg),
  async sendWhatsAppPdf(to, file, caption, cfg, template) {
    const upload = await uploadWhatsAppMedia(file.content, file.filename, "application/pdf", cfg);
    if (!upload.ok) return { success: false, error: upload.error };
    if (template) {
      return sendWhatsAppTemplateMessage(to, template.name, template.language, template.params, cfg, { mediaId: upload.mediaId, filename: file.filename });
    }
    return sendWhatsAppDocument(to, upload.mediaId, file.filename, caption, cfg);
  },
  emailConfigured: () => emailIsConfigured(),
  async sendEmail(message) {
    const sent = await sendEmail(message);
    return sent.success ? { success: true, messageId: sent.messageId } : { success: false, error: sent.error };
  },
  async sendSms(to, body, orgId) {
    const cfg = await getAtConfig(await getOrgWhatsAppConfig(orgId), orgId);
    if (!cfg) return { success: false, error: "SMS is not set up", errorCode: "NOT_CONFIGURED" };
    return sendSms(to, body, cfg, orgId);
  },
};

let current: MessageProviders = metaAndResend;

/** The providers the outbox sends through. */
export function messageProviders(): MessageProviders {
  return current;
}

/**
 * Use these providers instead of Meta and Resend until the returned function
 * is called. For tests only: any method not given falls back to the real one.
 */
export function setMessageProvidersForTests(providers: Partial<MessageProviders>): () => void {
  const previous = current;
  current = { ...metaAndResend, ...providers };
  return () => {
    current = previous;
  };
}
