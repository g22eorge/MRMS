import { describe, expect, it, mock } from "bun:test";

let row: Record<string, unknown> | null = null;
mock.module("@/lib/notifications/client-words", () => ({ businessNameFor: async () => "Eagle Info Solutions" }));
mock.module("@/lib/prisma", () => ({
  prisma: {
    communicationTemplate: { findFirst: async () => row },
    organization: { findUnique: async () => ({ tradeKey: null, tradeWhatsAppTemplates: false }) },
  },
}));

const { whatsAppTestMessage } = await import("@/lib/notifications/whatsapp-test-message");

describe("the test message on the WhatsApp page", () => {
  it("is the business's own approved job update, marked as a test", async () => {
    row = {
      isActive: true, subject: null, metaTemplateName: "job_status_update_v2", metaLanguageCode: "en",
      body: "Hello {customerName}, Update on Job #{jobNumber}: Status: {newStatusLabel}",
      variables: JSON.stringify(["customerName", "jobNumber", "newStatusLabel"]),
    };
    const m = await whatsAppTestMessage("org_1", "George");
    expect(m.metaTemplateName).toBe("job_status_update_v2");
    expect(m.metaTemplateLanguage).toBe("en");
    expect(JSON.parse(m.metaTemplateVars!)).toEqual(["George", "TEST", "Test message, please ignore"]);
    expect(m.body).toContain("please ignore");
  });

  it("is Meta's sample for a business with no approved message", async () => {
    row = null;
    expect((await whatsAppTestMessage("org_1", null)).metaTemplateName).toBe("hello_world");
  });
});
