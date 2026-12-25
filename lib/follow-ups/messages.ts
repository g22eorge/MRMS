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

const words = (list: string) => new Set(list.trim().split(/\s+/));
const GOODS = words(`
  laptop laptops notebook notebooks macbook macbooks imac desktop desktops computer computers pc pcs chromebook thinkpad elitebook probook
  prodesk elitedesk optiplex latitude inspiron vivobook zenbook ideapad thinkcentre phone phones smartphone smartphones iphone iphones ipad
  ipads tablet tablets galaxy tecno infinix itel redmi pixel printer printers scanner scanners projector projectors monitor monitors screen
  screens tv tvs television televisions server servers router routers switch switches ups camera cameras ssd hdd drive drives disk disks ram
  battery batteries charger chargers adapter adapters keyboard keyboards mouse headset headsets headphones earphones earbuds airpods speaker
  speakers watch smartwatch dock docks`);
const DESCRIBES = words(`
  hp dell lenovo apple mac acer asus toshiba samsung huawei xiaomi oppo vivo nokia google sony lg canon epson brother kyocera microsoft surface
  logitech jbl anker oraimo tp-link mikrotik cisco hikvision seagate sandisk kingston wd crucial apc mercury intel amd ryzen core ultra pro max plus
  mini air note spark camon hot smart fold flip se tower all in one gaming business touch touchscreen wireless wired bluetooth usb usb-c type-c
  type c external internal portable hard solid state flash power bank network wifi wi-fi smart led lcd full hd gb tb inch inches new used uk
  refurbished boxed open box original genuine grade black white silver gold grey gray blue green red pink purple with and the`);
const NO_WORKING_PARTS = /\b(bags?|backpacks?|sleeves?|cables?|cases?|covers?|pouch(?:es)?|stickers?|protectors?|guards?|stands?|mounts?|brackets?|pads?|straps?|tripods?|racks?|papers?|inks?|toners?|cartridges?|ruled|accessor(?:y|ies))\b/i;
const WORK = /\b(repair|servic|install|labou?r\b|diagnos|replac|configur|set[ -]?up|troubleshoot|recover|unlock|rent|hire|lease)/i;

/** Nobody is asked whether a bag or a cable is working well. A bag thrown in with a laptop is fine. */
export function worthAsking(description: string): boolean {
  return !NO_WORKING_PARTS.test(shortItemName(description).split(/\s(?:with|and)\s|\s*[+&]\s*/i)[0]);
}

/**
 * A line typed by hand that names goods sold. Every word must be one we know,
 * so work and charges nobody thought to list ("virus removal", "deposit") are
 * left out: silence is better than asking how someone's deposit is working.
 */
export function namesGoods(description: string): boolean {
  const main = shortItemName(description).toLowerCase().split(/\s(?:with|and)\s|\s*[+&]\s*/)[0];
  const parts = main.split(/[\s/]+/).filter(Boolean);
  return parts.some((w) => GOODS.has(w)) && parts.every((w) => GOODS.has(w) || DESCRIBES.has(w) || /\d/.test(w)) && !WORK.test(description);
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
