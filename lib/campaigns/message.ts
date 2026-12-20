/**
 * What one person is sent for a campaign, and by what. One place, so a test
 * message is exactly what a contact would get.
 */
import type { CampaignType } from "@prisma/client";

import type { SendMessageInput } from "@/lib/notifications/whatsapp-outbox";
import { personalised, templateValues, withOptOutLine } from "@/lib/campaigns/rules";
import { unsubscribeUrl, withUnsubscribeFooter } from "@/lib/campaigns/unsubscribe";

export type CampaignText = { name: string; type: CampaignType; subject: string | null; body: string };

export type WhatsAppRoute = {
  /** Whether this person wrote on WhatsApp in the last 24 hours. */
  wroteRecently: boolean;
  /** The organisation's approved campaign template, if it has set one. */
  template: { name: string; language: string } | null;
};

export const NO_WHATSAPP_ROUTE =
  "has not written on WhatsApp in the last 24 hours, and no approved campaign template is set (Settings, Notifications, WhatsApp)";

/** The message to send, or why there is none to send. A call campaign has none. */
export function campaignMessage(
  orgId: string,
  campaign: CampaignText,
  person: { fullName: string | null | undefined; to: string; clientId?: string | null; leadId?: string | null },
  whatsapp: WhatsAppRoute,
): SendMessageInput | { skip: string } {
  // Linked to the client when there is one, so it shows in their messages (AN).
  const common = { orgId, type: "CAMPAIGN_MESSAGE", onFailure: "dead", ...(person.clientId ? { clientId: person.clientId } : {}) } as const;
  const body = personalised(campaign.body, person.fullName);
  const to = person.to;

  if (campaign.type === "CALL") return { skip: "a call campaign is a list to phone, not a message" };
  // Every offer email ends with a link that stops them: campaign emails go
  // from a shared address, so a reply never reached the business (owner,
  // 2026-12-20). A test send to staff has no client or lead, so no link.
  if (campaign.type === "EMAIL") {
    const footer = unsubscribeUrl(orgId, { clientId: person.clientId, leadId: person.leadId });
    return { ...common, channel: "EMAIL", to, subject: campaign.subject || campaign.name, body: withUnsubscribeFooter(body, footer) };
  }
  // No "Reply STOP" on an SMS: the sender cannot receive a reply, so the line
  // would be a promise nobody could keep. Staff mark an SMS opt-out by hand,
  // which blocks the person the same way.
  if (campaign.type === "SMS") return { ...common, channel: "SMS", to, body };
  if (whatsapp.wroteRecently) return { ...common, channel: "WHATSAPP", to, body: withOptOutLine(body) };
  if (whatsapp.template) {
    return {
      ...common,
      channel: "WHATSAPP",
      to,
      body,
      metaTemplateName: whatsapp.template.name,
      metaTemplateLanguage: whatsapp.template.language,
      metaTemplateVars: JSON.stringify(templateValues(campaign.body, person.fullName)),
    };
  }
  return { skip: NO_WHATSAPP_ROUTE };
}
