import { tradeLook } from "@/lib/trades/look";
import { defaultDocumentCodeForSlug } from "@/lib/commercial/org-number";
import { recordAudit } from "@/lib/audit/record";
import { prisma, type Db, type TxClient } from "@/lib/prisma";

export const defaultBranding = {
  id: "singleton",
  companyName: "",
  companyTagline: "",
  companyAddressLine1: "",
  companyAddressLine2: "",
  companyContacts: "",
  companyEmail: "",
  companyWebsite: "",
  /// Printed on documents as the TIN. Empty means the org has none, and nothing
  /// is printed — not an empty "TIN:" label on every document it issues.
  companyTaxId: "",
  /// The organisation's own uploaded logo. Empty means it has none, which prints
  /// no logo rather than another tenant's.
  companyLogoUrl: "",
  documentTitle: "Job Card",
  quotePrefix: "EIS",
  quoteValidityDays: 30,
  sequencePadLength: 4,
  vatDefaultApplicable: false,
  vatRatePercent: 18,
  vatInclusive: false,
  vatLabel: "VAT",
  termsText:
    "Quotation valid for 30 days from date issued.\nRepair work begins only after approval is recorded.\nParts availability may affect final timeline.\nHidden pre-existing faults may affect final outcome.\nUncollected devices may attract storage fees after notice.",
  /// The business's own repair warranty, printed on assessment reports. Empty
  /// means it has not stated one, and the report claims none.
  repairWarrantyText: "",
  footerText: "",
  // Multi-line "PAYMENT TO" block shown on invoices/receipts. First line is the
  // bank name; remaining lines are branch / account name / account number.
  // Multiple accounts are separated by a blank line. This is the rendered form.
  paymentInstructions: "",
  // Structured source of the above: JSON array of
  // { bankName, branch, accountName, accountNumber } managed in Settings.
  paymentAccounts: "",
  signatureCompanyLabel: "Signed by: Company",
  signatureClientLabel: "Signed by: Client",
  // Color scheme - Black, Gold & White
  primaryColor: "#000000",
  secondaryColor: "#D4AF37",
  accentColor: "#D4AF37",
  backgroundColor: "#FFFFFF",
  surfaceColor: "#F5F5F5",
  borderColor: "#E5E5E5",

  // Template selections
  invoiceTemplateKey: "invoice_classic",
  quotationTemplateKey: "quote_classic",
  jobCardTemplateKey: "job_card_classic",
  receiptTemplateKey: "receipt_classic",
};

type BrandingSettings = typeof defaultBranding;

/**
 * Reads and writes the per-organisation document branding row. `updateBranding`
 * is the only writer.
 *
 * This module used to own the table: it ran `CREATE TABLE IF NOT EXISTS` on
 * every call, then inspected `PRAGMA table_info` and issued conditional
 * `ALTER TABLE` statements for fourteen columns that newer code expected. That
 * existed because production schema and datamodel had drifted apart and there
 * was no migration path. Migrations now guarantee the shape, so this is plain
 * Prisma.
 *
 * `coerceRow` is kept: callers rely on every field being a non-null primitive
 * with a default substituted, which is not what the nullable columns give back.
 */

const SINGLETON_ID = "singleton";

function coerceRow(row: Record<string, unknown>): BrandingSettings {
  return {
    id: "singleton",
    companyName: String(row.companyName ?? defaultBranding.companyName),
    companyTagline: row.companyTagline ? String(row.companyTagline) : "",
    companyAddressLine1: String(row.companyAddressLine1 ?? defaultBranding.companyAddressLine1),
    companyAddressLine2: String(row.companyAddressLine2 ?? defaultBranding.companyAddressLine2),
    companyContacts: String(row.companyContacts ?? defaultBranding.companyContacts),
    companyEmail: row.companyEmail ? String(row.companyEmail) : "",
    companyWebsite: row.companyWebsite ? String(row.companyWebsite) : "",
    companyTaxId: row.companyTaxId ? String(row.companyTaxId) : "",
    companyLogoUrl: row.companyLogoUrl ? String(row.companyLogoUrl) : "",
    documentTitle: String(row.documentTitle ?? defaultBranding.documentTitle),
    quotePrefix: String(row.quotePrefix ?? defaultBranding.quotePrefix),
    quoteValidityDays: Number(row.quoteValidityDays ?? defaultBranding.quoteValidityDays),
    sequencePadLength: Number(row.sequencePadLength ?? defaultBranding.sequencePadLength),
    vatDefaultApplicable: Boolean(row.vatDefaultApplicable ?? defaultBranding.vatDefaultApplicable),
    vatRatePercent: Number(row.vatRatePercent ?? defaultBranding.vatRatePercent),
    vatInclusive: Boolean(row.vatInclusive ?? defaultBranding.vatInclusive),
    vatLabel: String(row.vatLabel ?? defaultBranding.vatLabel),
    termsText: String(row.termsText ?? defaultBranding.termsText),
    repairWarrantyText: String(row.repairWarrantyText ?? defaultBranding.repairWarrantyText),
    footerText: String(row.footerText ?? defaultBranding.footerText),
    paymentInstructions: String(row.paymentInstructions ?? defaultBranding.paymentInstructions),
    paymentAccounts: String(row.paymentAccounts ?? defaultBranding.paymentAccounts),
    signatureCompanyLabel: String(row.signatureCompanyLabel ?? defaultBranding.signatureCompanyLabel),
    signatureClientLabel: String(row.signatureClientLabel ?? defaultBranding.signatureClientLabel),
    primaryColor: String(row.primaryColor ?? defaultBranding.primaryColor),
    secondaryColor: String(row.secondaryColor ?? defaultBranding.secondaryColor),
    accentColor: String(row.accentColor ?? defaultBranding.accentColor),
    backgroundColor: String(row.backgroundColor ?? defaultBranding.backgroundColor),
    surfaceColor: String(row.surfaceColor ?? defaultBranding.surfaceColor),
    borderColor: String(row.borderColor ?? defaultBranding.borderColor),

    invoiceTemplateKey: String(row.invoiceTemplateKey ?? defaultBranding.invoiceTemplateKey),
    quotationTemplateKey: String(row.quotationTemplateKey ?? defaultBranding.quotationTemplateKey),
    jobCardTemplateKey: String(row.jobCardTemplateKey ?? defaultBranding.jobCardTemplateKey),
    receiptTemplateKey: String(row.receiptTemplateKey ?? defaultBranding.receiptTemplateKey),
  };
}


/**
 * Branding for an organisation.
 *
 * A named organisation gets its own row or, when it has none yet, the blank
 * defaults under the account's own name. It never gets the old shared `singleton` row: that row belongs to
 * the install that predates organisations, and reading it for another
 * organisation printed one company's letterhead on another's documents. A read
 * that fails is an error, not blank branding: a document printed with no
 * company name because the database blinked is worse than one not printed.
 *
 * With no organisation named, the shared row is what there is to read.
 */
export async function getDocumentBrandingSettings(orgId?: string): Promise<BrandingSettings> {
  const row = orgId
    ? await prisma.documentBrandingSettings.findFirst({ where: { OR: [{ orgId }, { id: orgId }] } })
    : await prisma.documentBrandingSettings.findUnique({ where: { id: SINGLETON_ID } });
  const settings = row ? coerceRow(row as unknown as Record<string, unknown>) : { ...defaultBranding };
  if (orgId) await applyTradeAccent(orgId, settings);
  if (!orgId || (row && settings.companyName.trim())) return settings;

  // Nothing saved yet: the account's own name and document code, so its
  // documents still say whose they are and never carry another business's code.
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, slug: true } });
  const name = org?.name?.trim() ?? "";
  if (name && !settings.companyName.trim()) settings.companyName = name;
  if (name && settings.signatureCompanyLabel === defaultBranding.signatureCompanyLabel) settings.signatureCompanyLabel = `Signed by: ${name}`;
  if (!row && org?.slug) settings.quotePrefix = defaultDocumentCodeForSlug(org.slug);
  return settings;
}

/**
 * A trade's documents print in its own accent (lib/trades/look) until the
 * business picks colours of its own: only the gold that every business starts
 * with is replaced, never a colour someone chose. Repair keeps the gold.
 */
async function applyTradeAccent(orgId: string, settings: BrandingSettings): Promise<void> {
  if (settings.accentColor !== defaultBranding.accentColor && settings.secondaryColor !== defaultBranding.secondaryColor) return;
  let tradeKey: string | null | undefined = null;
  try {
    tradeKey = (await prisma.organization.findUnique({ where: { id: orgId }, select: { tradeKey: true } }))?.tradeKey;
  } catch {
    return; // the accent is a nicety; a failed read keeps the gold
  }
  const look = tradeLook(tradeKey);
  if (!look) return;
  if (settings.accentColor === defaultBranding.accentColor) settings.accentColor = look.documentAccent;
  if (settings.secondaryColor === defaultBranding.secondaryColor) settings.secondaryColor = look.documentAccent;
}

/** A change to branding: any of the settings, plus the stored logo. */
export type BrandingPatch = Partial<Omit<BrandingSettings, "id" | "companyLogoUrl">> & {
  companyLogoUrl?: string | null;
  companyLogoKey?: string | null;
};

/** Thrown by `updateBranding` for a value that cannot be stored. `message` is fit to show. */
export class BrandingRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrandingRefused";
  }
}

const COLOUR_FIELDS = ["primaryColor", "secondaryColor", "accentColor", "backgroundColor", "surfaceColor", "borderColor"] as const;
const TEMPLATE_FIELDS = ["invoiceTemplateKey", "quotationTemplateKey", "jobCardTemplateKey", "receiptTemplateKey"] as const;

/** The rules every writer's values must meet, whichever screen they came from. */
function assertBrandingPatch(patch: BrandingPatch) {
  for (const field of COLOUR_FIELDS) {
    const value = patch[field];
    if (value !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(value)) throw new BrandingRefused(`${field} must be a colour like #1A2B3C.`);
  }
  for (const field of TEMPLATE_FIELDS) {
    const value = patch[field];
    if (value !== undefined && !/^[a-z0-9_]{1,60}$/.test(value)) throw new BrandingRefused(`${field} is not a template.`);
  }
  const inRange = (field: "vatRatePercent" | "quoteValidityDays" | "sequencePadLength", min: number, max: number) => {
    const value = patch[field];
    if (value !== undefined && !(Number.isFinite(value) && value >= min && value <= max)) {
      throw new BrandingRefused(`${field} must be between ${min} and ${max}.`);
    }
  };
  inRange("vatRatePercent", 0, 100);
  inRange("quoteValidityDays", 1, 365);
  inRange("sequencePadLength", 1, 12);
  if (patch.companyName !== undefined && patch.companyName.length > 200) throw new BrandingRefused("The business name is too long.");
}

/**
 * The only writer of an organisation's branding.
 *
 * Changes the fields in `patch` and no others. An organisation's first write
 * creates its row from the blank defaults and a document code of its own, never
 * from the column defaults, which are one particular company's details. Each
 * change is recorded with who made it. Pass the caller's transaction as `tx`
 * to make the write and its record part of it.
 *
 * Returns the key of the logo file the row pointed at before, so a caller that
 * replaced or removed the logo can delete the old file.
 */
export async function updateBranding(
  orgId: string,
  patch: BrandingPatch,
  options: { actorUserId?: string | null; tx?: TxClient } = {},
): Promise<{ previousLogoKey: string | null }> {
  assertBrandingPatch(patch);
  const db: Db | TxClient = options.tx ?? prisma;
  const data = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));

  // Which settings changed, by name. The logo is named as "logo": where its
  // file is stored is not for the record.
  const changed = [...new Set(Object.keys(data).map((field) => (field.startsWith("companyLogo") ? "logo" : field)))];
  const record = () =>
    changed.length === 0
      ? Promise.resolve(true)
      : recordAudit(
          {
            orgId,
            actorUserId: options.actorUserId ?? null,
            entityType: "DocumentBrandingSettings",
            entityId: orgId,
            action: "BRANDING_UPDATED",
            summary: `Branding changed: ${changed.join(", ")}`,
          },
          options.tx,
        );

  const existing = await db.documentBrandingSettings.findUnique({ where: { orgId }, select: { companyLogoKey: true } });
  if (existing) {
    if (Object.keys(data).length > 0) await db.documentBrandingSettings.update({ where: { orgId }, data });
    await record();
    return { previousLogoKey: existing.companyLogoKey ?? null };
  }

  const { id: _id, ...blank } = defaultBranding;
  void _id;
  let quotePrefix = patch.quotePrefix;
  if (quotePrefix === undefined) {
    // Document numbers are unique across organisations while their counters
    // are per organisation, so each needs a code of its own from the start.
    const org = await db.organization.findUnique({ where: { id: orgId }, select: { slug: true } });
    quotePrefix = org?.slug ? defaultDocumentCodeForSlug(org.slug) : blank.quotePrefix;
  }
  await db.documentBrandingSettings.create({
    data: { ...blank, companyLogoUrl: null, ...data, quotePrefix, id: orgId, orgId },
  });
  await record();
  return { previousLogoKey: null };
}

/**
 * Save the settings form: every setting it carries, and not the logo, which
 * has its own actions and is not on the form.
 */
export async function saveDocumentBrandingSettings(orgId: string, data: BrandingSettings, actorUserId?: string | null) {
  const { id: _id, companyLogoUrl: _logo, ...settings } = data;
  void _id;
  void _logo;
  await updateBranding(orgId, settings, { actorUserId });
}
