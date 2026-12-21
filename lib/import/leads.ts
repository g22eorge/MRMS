/**
 * Decide, before anything is written, what a file of leads would do.
 *
 * A line whose phone number already belongs to a lead adds nothing: the same
 * person twice is two salespeople ringing one customer. If that line gives a
 * follow-up date, the existing lead takes the date (won and lost leads
 * excepted); otherwise it is skipped and counted. A number repeated further
 * down the same file, or a line with no name or no number, is skipped too.
 * Nothing here is a reason to refuse the whole file.
 */
import type { LeadSource, LeadStatus } from "@prisma/client";

import { parseAmount } from "@/lib/import/csv";
import { parseFollowUpDate } from "@/lib/leads/follow-up-dates";
import { phoneLookupVariants } from "@/lib/phone";
import { tidyLeadNames } from "@/lib/leads/tidy";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";

export const LEAD_COLUMNS = {
  fullName: ["name", "fullname", "lead", "leadname", "customer", "customername", "contact", "contactname"],
  phone: ["phone", "phonenumber", "mobile", "tel", "telephone", "contactnumber", "whatsapp"],
  email: ["email", "emailaddress"],
  organization: ["organization", "organisation", "company", "business", "companyname"],
  interest: ["interest", "interestedin", "product", "need", "wants"],
  source: ["source", "leadsource", "from", "channel", "camefrom"],
  estimatedValue: ["value", "estimatedvalue", "estvalue", "amount", "budget", "dealvalue"],
  notes: ["notes", "note", "comment", "comments", "remarks"],
  followUpAt: ["followup", "followupon", "followupdate", "nextfollowup", "followupby", "callon", "nextcall", "calldate", "nextcontact"],
};
export type LeadColumns = Record<keyof typeof LEAD_COLUMNS, number>;

export type PlannedLead = {
  fullName: string;
  phone: string;
  email: string | null;
  organization: string | null;
  interest: string | null;
  source: LeadSource;
  estimatedValue: number | null;
  notes: string | null;
  /** A day key, "2026-12-21", or null. */
  followUpDay: string | null;
};

/** A lead already in care that the file gives a follow-up date. */
export type PlannedFollowUp = { id: string; phone: string; day: string; line: number };

export type ExistingLead = { id: string; phone: string; status: LeadStatus };

const SOURCE_WORDS: Array<[LeadSource, string[]]> = [
  ["WALK_IN", ["walkin", "walk", "shop", "visit", "instore"]],
  ["REFERRAL", ["referral", "referred", "reference", "friend", "wordofmouth"]],
  ["PHONE", ["phone", "call", "called", "telephone"]],
  ["SOCIAL_MEDIA", ["social", "socialmedia", "facebook", "instagram", "tiktok", "twitter", "x", "whatsapp"]],
  ["WEBSITE", ["website", "web", "online", "site", "google"]],
];

/** "Walk in", "FACEBOOK" and "web site" read as the source they mean; anything else is Other. */
export function leadSourceFrom(text: string): LeadSource {
  const key = text.toLowerCase().replace(/[^a-z]/g, "");
  if (!key) return "OTHER";
  return SOURCE_WORDS.find(([, words]) => words.includes(key))?.[0] ?? "OTHER";
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function planLeadImport(input: { lines: string[][]; col: LeadColumns; existingLeads: ExistingLead[] }): {
  leads: PlannedLead[];
  followUps: PlannedFollowUp[];
  skipped: Array<{ line: number; reason: string }>;
} {
  const existing = new Map<string, ExistingLead>();
  for (const lead of input.existingLeads) for (const v of phoneLookupVariants(lead.phone)) existing.set(v, lead);
  const inFile = new Set<string>();
  const leads: PlannedLead[] = [];
  const followUps: PlannedFollowUp[] = [];
  const dated = new Set<string>();
  const skipped: Array<{ line: number; reason: string }> = [];

  input.lines.forEach((cells, index) => {
    const line = index + 2; // the header is line 1
    const at = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const fullName = sanitizeText(at(input.col.fullName));
    const phone = sanitizeText(at(input.col.phone));
    const dateText = at(input.col.followUpAt);
    const followUpDay = dateText ? parseFollowUpDate(dateText) : null;
    if (phone.replace(/\D/g, "").length < 3) {
      return void skipped.push({ line, reason: fullName.length < 2 ? "No name" : "No phone number" });
    }
    if (dateText && !followUpDay) return void skipped.push({ line, reason: `Follow-up date ${dateText} is not a date` });
    const variants = phoneLookupVariants(phone);
    const known = variants.map((v) => existing.get(v)).find(Boolean);
    if (known) {
      if (!followUpDay) return void skipped.push({ line, reason: `Phone ${phone} is already a lead` });
      if (known.status === "WON" || known.status === "LOST") {
        return void skipped.push({ line, reason: `Phone ${phone} is a ${known.status === "WON" ? "won" : "lost"} lead; no date set` });
      }
      if (dated.has(known.id)) return void skipped.push({ line, reason: `Phone ${phone} is in this file twice` });
      dated.add(known.id);
      return void followUps.push({ id: known.id, phone, day: followUpDay, line });
    }
    if (fullName.length < 2) return void skipped.push({ line, reason: "No name" });
    if (variants.some((v) => inFile.has(v))) return void skipped.push({ line, reason: `Phone ${phone} is in this file twice` });
    const email = at(input.col.email);
    if (email && !EMAIL.test(email)) return void skipped.push({ line, reason: `Email ${email} is not valid` });
    const value = parseAmount(at(input.col.estimatedValue) || undefined);
    variants.forEach((v) => inFile.add(v));
    const names = tidyLeadNames({ fullName, organization: sanitizeOptionalText(at(input.col.organization)) });
    leads.push({
      fullName: names.fullName,
      phone,
      email: sanitizeOptionalText(email),
      organization: names.organization,
      interest: sanitizeOptionalText(at(input.col.interest)),
      source: leadSourceFrom(at(input.col.source)),
      estimatedValue: value != null && value > 0 ? value : null,
      notes: sanitizeOptionalText(at(input.col.notes)),
      followUpDay,
    });
  });
  return { leads, followUps, skipped };
}
