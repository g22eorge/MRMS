/**
 * What a follow-up says, and when it is due. Pure: no database.
 *
 * Meta approves WhatsApp templates word for word, so the WhatsApp text is the
 * template with its values filled in: what staff read in the outbox is what
 * the client gets. An email says "call or WhatsApp" instead of "reply",
 * because replies to the shared sending address do not reach the business.
 */
import { monthsBefore } from "@/lib/campaigns/audience-rules";

export type FollowUpStage = "WEEK" | "SIX_MONTHS";
export type FollowUpSource = "REPAIR" | "SALE";

export type FollowUpTemplate = {
  stage: FollowUpStage;
  source: FollowUpSource;
  /** The name to give it in Meta. */
  name: string;
  label: string;
  category: "Utility" | "Marketing";
  /** {{1}} the client, {{2}} the item, {{3}} the business. */
  body: string;
};

export const FOLLOW_UP_LANGUAGE = "en";

export const FOLLOW_UP_TEMPLATES: readonly FollowUpTemplate[] = [
  {
    stage: "WEEK", source: "REPAIR", name: "follow_up_repair_week", label: "A week after a repair", category: "Utility",
    body: "Hi {{1}}, it has been a week since we finished work on your {{2}}. Is it working well?\n\nIf anything is not right, reply to this message and we will help. From {{3}}.",
  },
  {
    stage: "WEEK", source: "SALE", name: "follow_up_sale_week", label: "A week after a sale", category: "Utility",
    body: "Hi {{1}}, it has been a week since you bought the {{2}} from us. Is it working well?\n\nIf you need any help with it, reply to this message. From {{3}}.",
  },
  {
    stage: "SIX_MONTHS", source: "REPAIR", name: "follow_up_repair_six_months", label: "Six months after a repair", category: "Marketing",
    body: "Hi {{1}}, it has been six months since we worked on your {{2}}.\n\nIf you would like it checked or serviced, reply to this message and we will book a time that suits you. Reply STOP to stop these reminders. From {{3}}.",
  },
  {
    stage: "SIX_MONTHS", source: "SALE", name: "follow_up_sale_six_months", label: "Six months after a sale", category: "Marketing",
    body: "Hi {{1}}, it has been six months since you bought the {{2}} from us.\n\nIf you would like it checked or serviced, reply to this message and we will book a time that suits you. Reply STOP to stop these reminders. From {{3}}.",
  },
];

export function followUpTemplate(stage: FollowUpStage, source: FollowUpSource): FollowUpTemplate {
  return FOLLOW_UP_TEMPLATES.find((t) => t.stage === stage && t.source === source)!;
}

export type FollowUpValues = { client: string; item: string; business: string };

export function templateParams(v: FollowUpValues): string[] {
  return [v.client, v.item, v.business].map((text) => text.replace(/\s+/g, " ").trim() || "-");
}

export function whatsAppText(template: FollowUpTemplate, v: FollowUpValues): string {
  const params = templateParams(v);
  return template.body.replace(/\{\{(\d)\}\}/g, (_, n: string) => params[Number(n) - 1]);
}

export function emailText(template: FollowUpTemplate, v: FollowUpValues, phone: string | null): { subject: string; body: string } {
  const [client, item, business] = templateParams(v);
  const reach = phone ? `call or WhatsApp us on ${phone}` : "get in touch with us";
  const since = template.source === "REPAIR"
    ? template.stage === "WEEK" ? `we finished work on your ${item}` : `we worked on your ${item}`
    : `you bought the ${item} from us`;
  return template.stage === "WEEK"
    ? {
        subject: `How is your ${item}?`,
        body: `Hi ${client},\n\nIt has been a week since ${since}. Is it working well?\n\nIf ${template.source === "REPAIR" ? "anything is not right" : "you need any help with it"}, ${reach}.\n\n${business}`,
      }
    : {
        subject: `Is your ${item} due for a check?`,
        body: `Hi ${client},\n\nIt has been six months since ${since}.\n\nIf you would like it checked or serviced, ${reach} and we will book a time that suits you.\n\n${business}`,
      };
}

/** A stock name short enough for a sentence: its first line, before any specification. */
export function shortItemName(description: string): string {
  const first = description.split(/\r?\n/)[0].split(/\s+[–—-]\s+|\s*[|,(]\s*/)[0].replace(/\s+/g, " ").trim();
  if (first.length <= 60) return first;
  const cut = first.slice(0, 60);
  return cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : 60).trim();
}

const DAY_MS = 86_400_000;
/**
 * How late a follow-up may still go. A few days cover a missed run; without
 * the limit, turning this on would message every past client at once.
 */
export const CATCH_UP_DAYS = 5;

/** The finish or purchase dates that are due now: after `from`, up to `to`. */
export function dueBetween(stage: FollowUpStage, now: Date): { from: Date; to: Date } {
  const to = stage === "WEEK" ? new Date(now.getTime() - 7 * DAY_MS) : monthsBefore(now, 6);
  return { from: new Date(to.getTime() - CATCH_UP_DAYS * DAY_MS), to };
}
