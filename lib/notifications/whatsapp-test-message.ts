import { businessNameFor } from "@/lib/notifications/client-words";
import { renderCommunicationTemplate } from "@/lib/notifications/templates";

/**
 * What "Send test message" sends: the business's own approved job update,
 * marked as a test, so the test proves what clients get. Meta's sample,
 * hello_world, is on some accounts only (Eagle's second one never had it), so
 * it is just what is left for a business with no approved message.
 */
export async function whatsAppTestMessage(orgId: string, name: string | null | undefined) {
  const own = await renderCommunicationTemplate({
    orgId,
    key: "JOB_STATUS_UPDATE",
    channel: "WHATSAPP",
    variables: {
      customerName: name?.trim() || "there",
      jobNumber: "TEST",
      newStatus: "Test message, please ignore",
      newStatusLabel: "Test message, please ignore",
      companyName: await businessNameFor(orgId),
      work: "repair",
    },
  });
  if (!own.metaTemplateName) return { body: "Test message", metaTemplateName: "hello_world", metaTemplateLanguage: "en_US" };
  return {
    body: own.body || "Test message",
    metaTemplateName: own.metaTemplateName,
    metaTemplateLanguage: own.metaLanguageCode,
    metaTemplateVars: own.metaParamValues.length > 0 ? JSON.stringify(own.metaParamValues) : null,
  };
}
