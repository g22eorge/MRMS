import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

/**
 * The app's side of the three things that leave the building: a stored photo,
 * a WhatsApp message and an email. Real keys are not available to a test, so
 * each provider is replaced by a stand-in that records what it was sent and
 * answers the way the real one does. What these cannot show is that the live
 * keys work; docs/live-checks.md lists the checks to run once on the live site.
 */
type Stored = { name: string; type: string; size: number; acl: string };
const stored: Stored[] = [];
let uploadAnswers: Array<"ok" | "socket" | "refused"> = [];

mock.module("server-only", () => ({}));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async uploadFiles(file: File, options: { acl: string }) {
      const answer = uploadAnswers.shift() ?? "ok";
      if (answer === "socket") return { data: null, error: { code: "UND_ERR_SOCKET", message: "other side closed" } };
      if (answer === "refused") return { data: null, error: { code: "FORBIDDEN", message: "Invalid token" } };
      stored.push({ name: file.name, type: file.type, size: file.size, acl: options.acl });
      return { data: { key: `key${stored.length}`, ufsUrl: `https://standin.ufs.sh/f/key${stored.length}` }, error: null };
    }
  },
}));

const sentEmails: Array<Record<string, unknown>> = [];
let emailAnswer: { data?: { id: string }; error?: { message: string } } = { data: { id: "email_1" } };
mock.module("resend", () => ({
  Resend: class {
    emails = {
      send: async (message: Record<string, unknown>) => {
        sentEmails.push(message);
        return emailAnswer;
      },
    };
  },
}));

const { uploadJobImage } = await import("@/lib/blob-storage");
const { sendEmail } = await import("@/lib/notifications/email");
const { connectWhatsAppNumber, sendWhatsAppTemplateMessage } = await import("@/lib/notifications/whatsapp");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const photo = () => new File([PNG], "front.png", { type: "image/png" });
const saved = { ...process.env };
const realFetch = globalThis.fetch;

beforeEach(() => {
  stored.length = 0;
  sentEmails.length = 0;
  uploadAnswers = [];
  emailAnswer = { data: { id: "email_1" } };
  process.env.UPLOADTHING_TOKEN = Buffer.from(JSON.stringify({ apiKey: "standin", appId: "standin", regions: ["x"] })).toString("base64");
  delete process.env.BLOB_READ_WRITE_TOKEN;
  process.env.RESEND_API_KEY = "standin";
  process.env.RESEND_FROM = "Shop <shop@example.test>";
  delete process.env.RESEND_ALERTS_FROM;
});

afterEach(() => {
  process.env = { ...saved };
  globalThis.fetch = realFetch;
});

describe("a repair photo is stored", () => {
  it("hands the image to storage and returns where it is kept", async () => {
    const result = await uploadJobImage("job_1", photo());
    expect(result).toEqual({ ok: true, image: { url: "https://standin.ufs.sh/f/key1", key: "key1", mimeType: "image/png", sizeBytes: PNG.length } });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ type: "image/png", size: PNG.length });
    // Named after the job, never after what the client called the file.
    expect(stored[0].name.startsWith("job_1-")).toBe(true);
    expect(stored[0].name).not.toContain("front");
  });

  it("tries once more when the connection drops mid-upload", async () => {
    uploadAnswers = ["socket", "ok"];
    const result = await uploadJobImage("job_1", photo());
    expect(result.ok).toBe(true);
    expect(stored).toHaveLength(1);
  });

  it("says the upload failed, with the reason, when storage refuses it", async () => {
    uploadAnswers = ["refused"];
    const result = await uploadJobImage("job_1", photo());
    expect(result).toEqual({ ok: false, error: "Upload failed: Invalid token" });
    expect(stored).toHaveLength(0);
  });

  it("stores nothing that is not an image", async () => {
    const page = new File([new TextEncoder().encode("<html></html>")], "page.png", { type: "image/png" });
    expect(await uploadJobImage("job_1", page)).toEqual({ ok: false, error: "That file is not a valid image." });
    expect(stored).toHaveLength(0);
  });
});

describe("a WhatsApp message is handed to the provider", () => {
  const config = { phoneNumberId: "PHONE_ID", accessToken: "standin-token" } as Parameters<typeof sendWhatsAppTemplateMessage>[4];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const answerWith = (status: number, body: unknown) => {
    calls.length = 0;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  };

  it("sends the template, to the full international number, with the organisation's own key", async () => {
    answerWith(200, { messages: [{ id: "wamid.1" }] });
    const result = await sendWhatsAppTemplateMessage("0772 000 111", "job_ready", "en", ["Asha", "JOB-1"], config);
    expect(result).toEqual({ success: true, messageId: "wamid.1" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://graph.facebook.com/v21.0/PHONE_ID/messages");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer standin-token");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.to).toBe("256772000111");
    expect(body.template).toEqual({
      name: "job_ready",
      language: { code: "en" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "JOB-1" }] }],
    });
  });

  it("puts the PDF on top of an approved message that carries one", async () => {
    answerWith(200, { messages: [{ id: "wamid.2" }] });
    await sendWhatsAppTemplateMessage("0772000111", "invoice_ready_v1", "en", ["Asha", "INV-1"], config, { mediaId: "media.1", filename: "invoice.pdf" });
    expect(JSON.parse(String(calls[0].init.body)).template.components).toEqual([
      { type: "header", parameters: [{ type: "document", document: { id: "media.1", filename: "invoice.pdf" } }] },
      { type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "INV-1" }] },
    ]);
  });

  it("connects a number: registers it with its PIN, then brings its replies here", async () => {
    answerWith(200, { success: true });
    expect(await connectWhatsAppNumber({ ...config!, businessAccountId: "WABA" }, "123456")).toEqual({ ok: true, replies: true });
    expect(calls.map((c) => c.url)).toEqual(["https://graph.facebook.com/v21.0/PHONE_ID/register", "https://graph.facebook.com/v21.0/WABA/subscribed_apps"]);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ messaging_product: "whatsapp", pin: "123456" });
    answerWith(400, { error: { message: "Two step verification PIN Mismatch", code: 133005 } });
    expect(await connectWhatsAppNumber(config!, "123456")).toMatchObject({ ok: false, errorCode: "133005" });
    expect(calls).toHaveLength(1);
  });

  it("reports the provider's refusal and its code, so the outbox can show why", async () => {
    answerWith(400, { error: { message: "(#133010) Account not registered", code: 133010 } });
    const result = await sendWhatsAppTemplateMessage("0772000111", "job_ready", "en", [], config);
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("133010");
    expect(result.error).toContain("133010");
  });

  it("does not call the provider at all when nothing is set up", async () => {
    answerWith(200, {});
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const result = await sendWhatsAppTemplateMessage("0772000111", "job_ready", "en", []);
    expect(result).toEqual({ success: false, error: "WhatsApp not configured" });
    expect(calls).toHaveLength(0);
  });
});

describe("an email is handed to the provider", () => {
  it("sends from the configured address with the attachment", async () => {
    const pdf = Buffer.from("%PDF-1.4");
    const result = await sendEmail({ to: "client@example.test", subject: "Your invoice", text: "Attached.", attachments: [{ filename: "invoice.pdf", content: pdf }] });
    expect(result).toEqual({ success: true, messageId: "email_1" });
    expect(sentEmails).toEqual([
      { from: "Shop <shop@example.test>", to: "client@example.test", subject: "Your invoice", text: "Attached.", html: expect.stringContaining("Attached."), attachments: [{ filename: "invoice.pdf", content: pdf }] },
    ]);
  });

  it("names a link to our own site in words, and never prints its address", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://care.example.test";
    await sendEmail({ to: "client@example.test", subject: "Hi", text: "Track your repair live: https://care.example.test/status/EIS-3/2025/0042" });
    const html = String((sentEmails[0] as { html?: string }).html);
    expect(html).toContain('href="https://care.example.test/status/EIS-3/2025/0042"');
    expect(html).toContain(">Track your repair live</a>");
    expect(html).not.toContain(">https://");
  });

  it("reports the provider's refusal", async () => {
    emailAnswer = { error: { message: "The example.test domain is not verified" } };
    const result = await sendEmail({ to: "client@example.test", subject: "Hi", text: "Hi" });
    expect(result).toEqual({ success: false, error: "The example.test domain is not verified" });
  });

  it("sends nothing when no key is set", async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendEmail({ to: "client@example.test", subject: "Hi", text: "Hi" })).toEqual({ success: false, error: "Email not configured" });
    expect(sentEmails).toHaveLength(0);
  });
});
