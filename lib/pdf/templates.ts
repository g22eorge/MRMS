import "@/lib/pdf/no-hyphenation";
import type { OrgPlan } from "@prisma/client";

import type { ComponentType } from "react";

import { EagleInfoInvoiceAdapter }  from "@/lib/pdf/EagleInfoInvoiceAdapter";
import { EagleInfoJobCardDocument } from "@/lib/pdf/EagleInfoJobCardDocument";
import { EagleInfoQuotationAdapter }from "@/lib/pdf/EagleInfoQuotationAdapter";
import { InvoiceDocumentItemized } from "./InvoiceDocumentItemized";
import { QuotationDocumentTechnical } from "./QuotationDocumentTechnical";
import { SaleReceiptDocument }          from "@/lib/pdf/SaleReceiptDocument";
import { SaleReceiptDocumentItemized }  from "@/lib/pdf/SaleReceiptDocumentItemized";
import { SaleReceiptDocumentThermal }   from "@/lib/pdf/SaleReceiptDocumentThermal";

export type DocKind = "INVOICE" | "QUOTATION" | "JOB_CARD" | "RECEIPT";

export type TemplateKey =
  // Invoice
  | "invoice_classic"
  | "invoice_itemized"
  // Quotation
  | "quote_classic"
  | "quote_technical"
  // Job Card
  | "job_card_classic"
  // Receipt
  | "receipt_classic"
  | "receipt_thermal"
  | "receipt_itemized"

export type TemplateDef = {
  kind: DocKind;
  key: TemplateKey;
  label: string;
  description: string;
  previewColor: string; // Tailwind color class for preview swatch
  minPlan: OrgPlan;
  templateNumber: number; // position within its kind
};

const PLAN_ORDER: Record<OrgPlan, number> = {
  STARTER:    1,
  STANDARD:   2,
  GROWTH:     3,
  PREMIUM:    4,
  ENTERPRISE: 5,
};

function planAllows(current: OrgPlan, minPlan: OrgPlan) {
  return PLAN_ORDER[current] >= PLAN_ORDER[minPlan];
}

export const DOC_TEMPLATES: TemplateDef[] = [
  // ── INVOICE ────────────────────────────────────────────────────────────────
  { kind: "INVOICE", key: "invoice_classic",   label: "Default",   description: "Clean professional layout, works everywhere",            previewColor: "bg-slate-500",  minPlan: "STARTER",    templateNumber: 1 },
  { kind: "INVOICE", key: "invoice_itemized",  label: "Itemized",  description: "Every line with stock code and tax, plus paid and balance", previewColor: "bg-teal-600",   minPlan: "PREMIUM",    templateNumber: 2 },

  // ── QUOTATION ──────────────────────────────────────────────────────────────
  { kind: "QUOTATION", key: "quote_classic",   label: "Default",   description: "Standard quotation with validity period",                previewColor: "bg-slate-500",  minPlan: "STARTER",    templateNumber: 1 },
  { kind: "QUOTATION", key: "quote_technical", label: "Technical", description: "Assessment, per-line specification and an exclusions block", previewColor: "bg-orange-500", minPlan: "PREMIUM",    templateNumber: 2 },

  // ── JOB_CARD ───────────────────────────────────────────────────────────────
  { kind: "JOB_CARD", key: "job_card_classic",   label: "Default",   description: "Standard workshop job card with diagnosis",            previewColor: "bg-slate-500",  minPlan: "STARTER",    templateNumber: 1 },

  // ── RECEIPT ────────────────────────────────────────────────────────────────
  { kind: "RECEIPT", key: "receipt_classic",   label: "Default",    description: "Simple payment receipt",                               previewColor: "bg-slate-500",   minPlan: "STARTER",    templateNumber: 1 },
  { kind: "RECEIPT", key: "receipt_thermal",   label: "Thermal",    description: "Narrow 80mm thermal printer format",                   previewColor: "bg-neutral-600", minPlan: "STANDARD",   templateNumber: 2 },
  { kind: "RECEIPT", key: "receipt_itemized",  label: "Itemized",   description: "Shows every line with SKU, unit price and balance",     previewColor: "bg-teal-600",    minPlan: "PREMIUM",    templateNumber: 3 },
];

export function templatesFor(kind: DocKind, plan: OrgPlan) {
  return DOC_TEMPLATES.filter((t) => t.kind === kind && planAllows(plan, t.minPlan));
}

export function templatesForAll(kind: DocKind) {
  return DOC_TEMPLATES.filter((t) => t.kind === kind);
}

export function splitTemplatesByPlan(kind: DocKind, plan: OrgPlan) {
  const all = templatesForAll(kind);
  const allowed = all.filter((t) => planAllows(plan, t.minPlan));
  const locked = all.filter((t) => !planAllows(plan, t.minPlan));
  return { allowed, locked };
}

export function planLabel(plan: OrgPlan) {
  const labels: Record<OrgPlan, string> = {
    STARTER:    "ValuDuka",
    STANDARD:   "ValuDuka Plus",
    GROWTH:     "ValuDuka Pro",
    PREMIUM:    "ValuDuka Max",
    ENTERPRISE: "ValuDuka ProMax",
  };
  return labels[plan] ?? plan;
}

export function resolveTemplateKey(params: {
  kind: DocKind;
  requestedKey: string | null | undefined;
  plan: OrgPlan;
}): TemplateKey {
  const allowed = templatesFor(params.kind, params.plan);
  const requested = params.requestedKey as TemplateKey;
  if (allowed.some((t) => t.key === requested)) return requested;
  return allowed[0]?.key ?? (fallbackKeyForKind(params.kind) as TemplateKey);
}

function fallbackKeyForKind(kind: DocKind) {
  if (kind === "INVOICE") return "invoice_classic";
  if (kind === "QUOTATION") return "quote_classic";
  if (kind === "JOB_CARD") return "job_card_classic";
  return "receipt_classic";
}

/* ── Key → component ───────────────────────────────────────────────────────
   Every resolver used to ignore its key and return the one default, so all
   five choices per document kind rendered the same PDF. The alternates were
   still sitting in lib/pdf/, orphaned when the Eagle Info adapters landed —
   which made the template picker, and the plan tiers gating it, promise
   something the product did not do. An ENTERPRISE customer picking
   "Executive" got the STARTER default.

   These maps are deliberately total over the keys the catalogue advertises:
   an entry here without a catalogue entry is dead, and a catalogue entry
   without one here is the bug this replaces. The ?? fallbacks are for a key
   read from the database that is no longer offered, which resolveTemplateKey
   already screens for.                                                      */

type InvoiceKey   = Extract<TemplateKey, `invoice_${string}`>;
type QuotationKey = Extract<TemplateKey, `quote_${string}`>;
type JobCardKey   = Extract<TemplateKey, `job_card_${string}`>;
type ReceiptKey   = Extract<TemplateKey, `receipt_${string}`>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const INVOICE_TEMPLATES: Record<InvoiceKey, ComponentType<any>> = {
  invoice_classic:   EagleInfoInvoiceAdapter,
  invoice_itemized:  InvoiceDocumentItemized,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const QUOTATION_TEMPLATES: Record<QuotationKey, ComponentType<any>> = {
  quote_classic:   EagleInfoQuotationAdapter,
  quote_technical: QuotationDocumentTechnical,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const JOB_CARD_TEMPLATES: Record<JobCardKey, ComponentType<any>> = {
  job_card_classic:   EagleInfoJobCardDocument,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const RECEIPT_TEMPLATES: Record<ReceiptKey, ComponentType<any>> = {
  receipt_classic:   SaleReceiptDocument,
  receipt_thermal:   SaleReceiptDocumentThermal,
  receipt_itemized:  SaleReceiptDocumentItemized,
};

// Different templates have different prop types; the caller is responsible for
// supplying a compatible props object.
//
// Eight templates are offered: the default for each kind of document, plus the
// itemized invoice, the technical quotation, and the itemized and till-roll
// receipts. Fourteen others were the same layouts in another colour and were
// removed on the owner's decision (2026-12-06). A business whose stored key is
// one of those gets the default: resolveTemplateKey screens for it.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function InvoiceTemplateComponent(key: TemplateKey): ComponentType<any> {
  return INVOICE_TEMPLATES[key as InvoiceKey] ?? EagleInfoInvoiceAdapter;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function QuotationTemplateComponent(key: TemplateKey): ComponentType<any> {
  return QUOTATION_TEMPLATES[key as QuotationKey] ?? EagleInfoQuotationAdapter;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function JobCardTemplateComponent(key: TemplateKey): ComponentType<any> {
  return JOB_CARD_TEMPLATES[key as JobCardKey] ?? EagleInfoJobCardDocument;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ReceiptTemplateComponent(key: TemplateKey): ComponentType<any> {
  // Thermal is a paper size, not a look: 80mm till roll.
  return RECEIPT_TEMPLATES[key as ReceiptKey] ?? SaleReceiptDocument;
}
