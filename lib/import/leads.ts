/**
 * Decide, before anything is written, what a file of leads would do.
 *
 * A line whose phone number already belongs to a lead is skipped and counted,
 * as is a number repeated further down the same file: the same person twice
 * is two salespeople ringing one customer. A line with no name or no number
 * is skipped too. Nothing here is a reason to refuse the whole file.
 */
import type { LeadSource } from "@prisma/client";

import { parseAmount } from "@/lib/import/csv";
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
};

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

export function planLeadImport(input: { lines: string[][]; col: LeadColumns; existingPhones: string[] }): {
  leads: PlannedLead[];
  skipped: Array<{ line: number; reason: string }>;
} {
  const existing = new Set(input.existingPhones.flatMap((p) => phoneLookupVariants(p)));
  const inFile = new Set<string>();
  const leads: PlannedLead[] = [];
  const skipped: Array<{ line: number; reason: string }> = [];

  input.lines.forEach((cells, index) => {
    const line = index + 2; // the header is line 1
    const at = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const fullName = sanitizeText(at(input.col.fullName));
    const phone = sanitizeText(at(input.col.phone));
    if (fullName.length < 2) return void skipped.push({ line, reason: "No name" });
    if (phone.replace(/\D/g, "").length < 3) return void skipped.push({ line, reason: "No phone number" });
    const variants = phoneLookupVariants(phone);
    if (variants.some((v) => existing.has(v))) return void skipped.push({ line, reason: `Phone ${phone} is already a lead` });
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
    });
  });
  return { leads, skipped };
}
