/**
 * The WhatsApp templates a business in a trade (lib/trades) submits to Meta,
 * so its client messages still go when the client has not written in the
 * last 24 hours: WhatsApp refuses free text then, and a service reminder
 * months after handover always falls outside that window.
 *
 * Repair businesses keep the shared templates (CommunicationTemplate rows);
 * those speak of a device and a repair. These five speak of any trade: the
 * item and the work are filled in ("your suit", "your vehicle").
 *
 * The business submits them, as written here, from its own WhatsApp Business
 * account (Meta approves templates per account), then ticks them as approved
 * in Settings > Notifications > WhatsApp (Organization.tradeWhatsAppTemplates).
 * Until then its messages go as plain text, as before.
 *
 * Meta's rules these follow: a body may not start or end with a variable, and
 * no two variables sit side by side. An empty value goes as a dash, since
 * Meta refuses an empty one (finding 70).
 *
 * Pure: no database, safe anywhere.
 */

export type TradeMetaTemplate = {
  /** The message it stands for (OutboundMessageType or template key). */
  keys: readonly string[];
  /** The name to give it in Meta, lower case with underscores. */
  name: string;
  /** What staff read in Settings. */
  label: string;
  /** The body to paste into Meta, with {{1}}, {{2}} and so on. */
  body: string;
  /** The message variable behind each {{n}}, in order. */
  params: readonly string[];
  /** A sample for each {{n}}, which Meta asks for when it is submitted. */
  samples: readonly string[];
};

export const TRADE_META_LANGUAGE = "en";

export const TRADE_META_TEMPLATES: readonly TradeMetaTemplate[] = [
  {
    keys: ["JOB_CREATED"],
    name: "duukar_job_booked",
    label: "Job booked in",
    body: "Hi {{1}}, we have your {{2}}. Its job number is {{3}}.\n\nFollow it here: {{4}}\n\nWe will message you as the work moves on. From {{5}}.",
    params: ["customerName", "item", "jobNumber", "trackingUrl", "companyName"],
    samples: ["Sarah", "suit", "JOB-2612-0001", "https://duukar.com/status/JOB-2612-0001", "Kato Tailors"],
  },
  {
    keys: ["JOB_STATUS_UPDATE", "JOB_COMPLETED"],
    name: "duukar_job_update",
    label: "Job update, including a request for approval",
    body: "Hi {{1}}, an update on your {{2}}, job {{3}}: {{4}}.\n\nSee it here: {{5}}\n\nFrom {{6}}.",
    params: ["customerName", "work", "jobNumber", "newStatusLabel", "trackingUrl", "companyName"],
    samples: ["Sarah", "order", "JOB-2612-0001", "Ready for your fitting", "https://duukar.com/status/JOB-2612-0001", "Kato Tailors"],
  },
  {
    keys: ["READY_FOR_PICKUP_NUDGE_1", "READY_FOR_PICKUP_NUDGE_2"],
    name: "duukar_ready_reminder",
    label: "Ready, a reminder",
    body: "Hi {{1}}, a reminder that your {{2}} (job {{3}}) is ready for you.\n\nReply if you would like to arrange collection or delivery. From {{4}}.",
    params: ["customerName", "item", "jobNumber", "companyName"],
    samples: ["Sarah", "suit", "JOB-2612-0001", "Kato Tailors"],
  },
  {
    keys: ["APPOINTMENT_BOOKED"],
    name: "duukar_appointment",
    label: "Appointment booked (a fitting or a visit)",
    body: "Hi {{1}}, your {{2}} for job {{3}} is booked for {{4}}.\n\nReply if you need another time. From {{5}}.",
    params: ["customerName", "appointment", "jobNumber", "when", "companyName"],
    samples: ["Sarah", "fitting", "JOB-2612-0001", "Mon 4 Jan at 10:00", "Kato Tailors"],
  },
  {
    keys: ["SERVICE_REMINDER"],
    name: "duukar_service_due",
    label: "Next service due",
    body: "Hi {{1}}, your {{2}} is due for its next service around {{3}}.\n\nReply to this message and we will book a time that suits you. From {{4}}.",
    params: ["customerName", "item", "dueDate", "companyName"],
    samples: ["Sarah", "generator", "4 Apr 2027", "Kato Power"],
  },
];

/** The trade template that carries this message, if any. */
export function tradeMetaTemplateFor(key: string): TradeMetaTemplate | null {
  return TRADE_META_TEMPLATES.find((t) => t.keys.includes(key)) ?? null;
}

/** The values for the template's {{1}}, {{2}}…, a dash for any that is empty. */
export function tradeMetaParams(template: TradeMetaTemplate, vars: Record<string, string | number | null | undefined>): string[] {
  return template.params.map((name) => {
    const v = vars[name];
    const text = v == null ? "" : String(v).replace(/\s+/g, " ").trim();
    return text === "" ? "-" : text;
  });
}

/** The body with its samples filled in, as Meta shows the preview. */
export function tradeMetaPreview(template: TradeMetaTemplate): string {
  return template.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => template.samples[Number(n) - 1] ?? "");
}
