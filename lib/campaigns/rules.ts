/**
 * The rules campaigns send by: what a person's reply means, what a message
 * says, and when WhatsApp will still accept free text. Pure, so they can be
 * tested without a database.
 */
import { normalizeUgPhone } from "@/lib/phone";

/** Added under SMS and WhatsApp text so a person knows how to stop them. */
export const OPT_OUT_LINE = "Reply STOP to stop these offers.";

export const OPT_OUT_CONFIRMATION = "You will not get any more offers from us. Messages about your own repairs and bills still come. Reply STOP ALL to stop those too, or START to get offers again.";
export const STOP_ALL_CONFIRMATION = "We will not send you automatic WhatsApp messages any more, not even when a repair is ready. Reply START to get them again.";
export const OPT_IN_CONFIRMATION = "You will get our WhatsApp messages again. Reply STOP to stop them.";

const STOP = new Set(["stop", "unsubscribe", "opt out", "optout", "no more"]);
const START = new Set(["start", "subscribe", "opt in", "optin"]);

/**
 * STOP, STOP ALL or START when the whole reply is that word, and nothing else. "Please
 * stop by tomorrow" is a customer talking, not an opt-out.
 */
export function campaignKeyword(text: string | null | undefined): "STOP" | "STOP ALL" | "START" | null {
  const word = (text ?? "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (word === "stop all") return "STOP ALL";
  if (STOP.has(word)) return "STOP";
  if (START.has(word)) return "START";
  return null;
}

/** The message with the person's name in it. */
export function personalised(body: string, name: string | null | undefined): string {
  return body.replaceAll("{name}", name?.trim() || "there");
}

/** Free text as sent by SMS or WhatsApp: the message, then how to stop. */
export function withOptOutLine(body: string): string {
  return body.includes(OPT_OUT_LINE) ? body : `${body.trimEnd()}\n\n${OPT_OUT_LINE}`;
}

/**
 * A value Meta accepts inside a template: one line, no tabs, no run of
 * spaces, at most 1,000 characters.
 */
export function templateValue(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 1000);
}

/** The two values the campaign template takes: the name, then the message. */
export function templateValues(body: string, name: string | null | undefined): string[] {
  return [templateValue(name?.trim() || "there"), templateValue(personalised(body, name))];
}

const WINDOW_MS = 24 * 60 * 60 * 1000;
/** A message sent in the window's last minutes can arrive after it closes. */
const MARGIN_MS = 10 * 60 * 1000;

/** Whether WhatsApp still accepts free text to someone who last wrote then. */
export function insideReplyWindow(lastInboundAt: Date | null | undefined, now: Date): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - lastInboundAt.getTime() < WINDOW_MS - MARGIN_MS;
}

/** The start of the window, for one query over every contact in a batch. */
export function replyWindowStart(now: Date): Date {
  return new Date(now.getTime() - (WINDOW_MS - MARGIN_MS));
}

/**
 * The moment a "2026-12-06T14:30" typed into a date-and-time box means in the
 * organisation's own time zone. Read as the server's time it would send a
 * Kampala campaign three hours late.
 */
export function wallTimeIn(value: string | null | undefined, zone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? "");
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  // What the zone's clock reads at that UTC instant tells us its offset.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(asUtc));
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const shown = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"));
  const at = new Date(asUtc - (shown - asUtc));
  return Number.isNaN(at.getTime()) ? null : at;
}

/** The other way: a moment as the "2026-12-06T14:30" the organisation's clock shows, for a date-and-time box. */
export function wallTimeValue(at: Date | null | undefined, zone: string): string {
  if (!at) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(at);
  const read = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}`;
}

export const CAMPAIGN_TYPE_LABEL = { EMAIL: "Email", SMS: "SMS", WHATSAPP: "WhatsApp", CALL: "Phone calls" } as const;

/** The form inbound WhatsApp numbers are stored in: digits, country code first. */
export function whatsappKey(phone: string | null | undefined): string | null {
  if (!phone) return null;
  return normalizeUgPhone(phone, { format: "whatsapp" }) ?? (phone.replace(/\D+/g, "") || null);
}

/** Every way one number may have been typed into a client or lead. */
export function phoneSpellings(phone: string): string[] {
  const key = whatsappKey(phone);
  const local = key && key.startsWith("256") ? `0${key.slice(3)}` : null;
  return [...new Set([phone, key, key ? `+${key}` : null, local].filter((v): v is string => Boolean(v)))];
}
