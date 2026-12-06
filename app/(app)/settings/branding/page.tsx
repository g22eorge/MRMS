// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { planIncludes } from "@/lib/plan-limits";
import { access, stat } from "node:fs/promises";
import path from "node:path";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { defaultBranding, getDocumentBrandingSettings, saveDocumentBrandingSettings, updateBranding } from "@/lib/document-branding";
import { documentCodeRefusal, plainFieldProblem } from "@/lib/branding-form";
import { documentCodeTakenByAnotherOrg, invalidateOrgNumberConfig } from "@/lib/commercial/org-number";
import { BankAccountsEditor } from "@/components/settings/BankAccountsEditor";
import { parsePaymentAccounts, formatPaymentAccounts } from "@/lib/branding-accounts";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { uploadOrgLogo, deleteBlobObject } from "@/lib/blob-storage";
import { can } from "@/lib/permissions";
import { planLabel, resolveTemplateKey, splitTemplatesByPlan } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";

import { isShippedDefaultTerms } from "@/lib/quote-terms";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const summaryClass = "cursor-pointer select-none px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** Marks a box that must be filled in. */
function Star() {
  return <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>;
}

type SearchParams = {
  saved?: string;
  error?: string;
  profileSaved?: string;
};

const logoFiles = [
  { name: "eagle-info-logo.png", type: "image/png" },
  { name: "eagle-info-logo.jpg", type: "image/jpeg" },
  { name: "eagle-info-logo.jpeg", type: "image/jpeg" },
  { name: "eagle-info-logo.webp", type: "image/webp" },
];

const brandingSchema = z.object({
  companyName: z.string().min(2).max(120),
  companyTagline: z.string().max(120).optional(),
  companyAddressLine1: z.string().min(3).max(180),
  // Optional in reality — plenty of businesses have a single-line address, and
  // requiring 3+ chars here blocked the whole form with no visible reason.
  companyAddressLine2: z.string().max(180),
  companyContacts: z.string().min(3).max(180),
  companyEmail: z.string().email().optional(),
  companyWebsite: z.string().max(200).optional(),
  companyTaxId: z.string().max(40).optional(),
  documentTitle: z.string().min(2).max(60),
  // Length is checked by documentCodeRefusal, which lets a workspace keep the code it holds.
  quotePrefix: z.string().max(60),
  quoteValidityDays: z.coerce.number().int().min(1).max(365),
  sequencePadLength: z.coerce.number().int().min(2).max(8),
  vatDefaultApplicable: z.enum(["true", "false"]),
  vatRatePercent: z.coerce.number().min(0).max(100),
  vatInclusive: z.enum(["true", "false"]),
  vatLabel: z.string().min(2).max(30),
  // Both are free-text document decoration, not business-critical data, and a
  // blank footer is already the system default. Leaving them empty is a valid
  // choice — don't block saving the rest of the branding over it.
  termsText: z.string().max(2000),
  footerText: z.string().max(180),
  paymentAccounts: z.string().max(4000).optional().default(""),
  signatureCompanyLabel: z.string().min(2).max(120),
  signatureClientLabel: z.string().min(2).max(120),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#000000"),
  secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#666666"),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#333333"),
  backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#FFFFFF"),
  surfaceColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#F5F5F5"),
  borderColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#E5E5E5"),

  invoiceTemplateKey: z.preprocess((v) => {
    const text = String(v ?? "").trim();
    return text ? text : undefined;
  }, z.string().min(1).optional()),
  quotationTemplateKey: z.preprocess((v) => {
    const text = String(v ?? "").trim();
    return text ? text : undefined;
  }, z.string().min(1).optional()),
  jobCardTemplateKey: z.preprocess((v) => {
    const text = String(v ?? "").trim();
    return text ? text : undefined;
  }, z.string().min(1).optional()),
  receiptTemplateKey: z.preprocess((v) => {
    const text = String(v ?? "").trim();
    return text ? text : undefined;
  }, z.string().min(1).optional()),
});

function normalizeOptionalEmail(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : undefined;
}

function normalizeOptionalWebsite(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return undefined;
  return text.replace(/^https?:\/\//, "");
}

/**
 * The organisation's own logo, falling back to a bundled file only on care.
 *
 * This used to scan public/ unconditionally, which is why every tenant saw
 * Eagle Info's logo in their own branding preview — the same shared file the
 * upload wrote to.
 */
async function resolveLogoPreview(orgLogoUrl?: string | null) {
  if (orgLogoUrl) return orgLogoUrl;

  const { getDeploymentContext } = await import("@/lib/deployment-context");
  const deployment = await getDeploymentContext().catch(() => null);
  if (!deployment || deployment.mode !== "CARE_SINGLE_TENANT") return null;

  for (const file of logoFiles) {
    const filePath = path.join(process.cwd(), "public", file.name);
    try {
      await access(filePath);
      const info = await stat(filePath);
      return `/${file.name}?v=${info.mtimeMs}`;
    } catch {
      // continue
    }
  }
  return null;
}


export default async function BrandingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (!can.manageUsers(user)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true } }).catch(() => null);
  const plan = org?.plan ?? "STARTER";
  const settings = await getDocumentBrandingSettings(orgId);
  const preview = await resolveLogoPreview(settings.companyLogoUrl);

  const invoiceTemplates = splitTemplatesByPlan("INVOICE", plan);
  const quotationTemplates = splitTemplatesByPlan("QUOTATION", plan);
  const jobCardTemplates = splitTemplatesByPlan("JOB_CARD", plan);
  const receiptTemplates = splitTemplatesByPlan("RECEIPT", plan);

  const selectedInvoiceKey = resolveTemplateKey({ kind: "INVOICE", requestedKey: (settings as unknown as { invoiceTemplateKey?: string | null }).invoiceTemplateKey, plan });
  const selectedQuoteKey = resolveTemplateKey({ kind: "QUOTATION", requestedKey: (settings as unknown as { quotationTemplateKey?: string | null }).quotationTemplateKey, plan });
  const selectedJobCardKey = resolveTemplateKey({ kind: "JOB_CARD", requestedKey: (settings as unknown as { jobCardTemplateKey?: string | null }).jobCardTemplateKey, plan });
  const selectedReceiptKey = resolveTemplateKey({ kind: "RECEIPT", requestedKey: (settings as unknown as { receiptTemplateKey?: string | null }).receiptTemplateKey, plan });

  async function uploadLogoAction(formData: FormData) {
    "use server";

    const { user: currentUser, orgId: logoOrgId, org: sessionOrg } = await requireOrgSession();
    if (currentUser.role !== "ADMIN") {
      redirect("/dashboard");
    }
    assertOrgCanMutate({
      access: sessionOrg.access,
      userRole: currentUser.role,
      userAccessMode: currentUser.accessMode,
      kind: "GENERAL",
    });

    const file = formData.get("logo");
    if (!(file instanceof File) || file.size === 0) {
      redirect("/settings/branding?error=Select+a+logo+file");
    }

    // Per organisation, in blob storage. This used to write every upload to
    // public/eagle-info-logo.png — one shared file with one tenant's name in it
    // — so on the multi-tenant deployment a tenant uploading their logo
    // replaced every other tenant's, and on a read-only serverless filesystem
    // the write failed outright. Validation (type, size, magic bytes) lives in
    // uploadOrgLogo alongside the job-photo path.
    if (!(await planIncludes(logoOrgId, "customBranding"))) {
      redirect(`/settings/branding?error=${encodeURIComponent("Your own logo on documents is not part of your plan. Upgrade your plan to add it.")}`);
    }

    const result = await uploadOrgLogo(logoOrgId, file);
    if (!result.ok) {
      redirect(`/settings/branding?error=${encodeURIComponent(result.error)}`);
    }

    let previousKey: string | null = null;
    try {
      ({ previousLogoKey: previousKey } = await updateBranding(logoOrgId, { companyLogoUrl: result.image.url, companyLogoKey: result.image.key }, { actorUserId: currentUser.id }));
    } catch (error) {
      // The file is up but nothing points at it; do not leave it behind.
      void deleteBlobObject(result.image.key);
      throw error;
    }
    // Only after the row points at the new one, so a failed delete cannot leave
    // the organisation with no logo at all.
    if (previousKey) void deleteBlobObject(previousKey);

    revalidatePath("/settings/branding");
    redirect(flash("/settings/branding?saved=1", "Saved"));
  }

  async function removeLogoAction() {
    "use server";

    const { user: currentUser, orgId: logoOrgId, org: sessionOrg } = await requireOrgSession();
    if (currentUser.role !== "ADMIN") {
      redirect("/dashboard");
    }
    assertOrgCanMutate({
      access: sessionOrg.access,
      userRole: currentUser.role,
      userAccessMode: currentUser.accessMode,
      kind: "GENERAL",
    });

    const { previousLogoKey: previousKey } = await updateBranding(logoOrgId, { companyLogoUrl: null, companyLogoKey: null }, { actorUserId: currentUser.id });
    if (previousKey) void deleteBlobObject(previousKey);

    revalidatePath("/settings/branding");
    redirect(flash("/settings/branding?saved=1", "Logo removed"));
  }

  async function saveBrandingAction(formData: FormData) {
    "use server";

    const { user: currentUser, orgId: saveOrgId, org: saveOrg } = await requireOrgSession();
    if (currentUser.role !== "ADMIN") {
      redirect("/dashboard");
    }
    assertOrgCanMutate({
      access: saveOrg.access,
      userRole: currentUser.role,
      userAccessMode: currentUser.accessMode,
      kind: "GENERAL",
    });

    const parsed = brandingSchema.safeParse({
      companyName: String(formData.get("companyName") ?? ""),
      companyTagline: String(formData.get("companyTagline") ?? ""),
      companyAddressLine1: String(formData.get("companyAddressLine1") ?? ""),
      companyAddressLine2: String(formData.get("companyAddressLine2") ?? ""),
      companyContacts: String(formData.get("companyContacts") ?? ""),
      companyEmail: normalizeOptionalEmail(formData.get("companyEmail")),
      companyWebsite: normalizeOptionalWebsite(formData.get("companyWebsite")),
      companyTaxId: String(formData.get("companyTaxId") ?? "").trim() || undefined,
      documentTitle: String(formData.get("documentTitle") ?? ""),
      quotePrefix: String(formData.get("quotePrefix") ?? ""),
      quoteValidityDays: formData.get("quoteValidityDays"),
      sequencePadLength: formData.get("sequencePadLength"),
      vatDefaultApplicable: String(formData.get("vatDefaultApplicable") ?? "false"),
      vatRatePercent: formData.get("vatRatePercent"),
      vatInclusive: String(formData.get("vatInclusive") ?? "false"),
      vatLabel: String(formData.get("vatLabel") ?? ""),
      termsText: String(formData.get("termsText") ?? ""),
      footerText: String(formData.get("footerText") ?? ""),
      paymentAccounts: String(formData.get("paymentAccounts") ?? ""),
      signatureCompanyLabel: String(formData.get("signatureCompanyLabel") ?? ""),
      signatureClientLabel: String(formData.get("signatureClientLabel") ?? ""),
      primaryColor: String(formData.get("primaryColor") ?? "#000000"),
      secondaryColor: String(formData.get("secondaryColor") ?? "#666666"),
      accentColor: String(formData.get("accentColor") ?? "#333333"),
      backgroundColor: String(formData.get("backgroundColor") ?? "#FFFFFF"),
      surfaceColor: String(formData.get("surfaceColor") ?? "#F5F5F5"),
      borderColor: String(formData.get("borderColor") ?? "#E5E5E5"),

      invoiceTemplateKey: String(formData.get("invoiceTemplateKey") ?? ""),
      quotationTemplateKey: String(formData.get("quotationTemplateKey") ?? ""),
      jobCardTemplateKey: String(formData.get("jobCardTemplateKey") ?? ""),
      receiptTemplateKey: String(formData.get("receiptTemplateKey") ?? ""),
    });

    if (!parsed.success) {
      // Name the offending fields. This used to redirect with a flat
      // "Invalid branding input", which left no way to tell what to fix.
      const labels: Record<string, string> = {
        companyName: "Business name", companyTagline: "Tagline",
        companyAddressLine1: "Address line 1", companyAddressLine2: "Address line 2",
        companyContacts: "Phone / contacts", companyEmail: "Email", companyWebsite: "Website", companyTaxId: "TIN",
        documentTitle: "Document title", quotePrefix: "Document code",
        quoteValidityDays: "Quote validity (days)", sequencePadLength: "Number padding",
        vatRatePercent: "VAT rate", vatLabel: "VAT label",
        termsText: "Terms text", footerText: "Footer text",
      };
      const detail = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${labels[String(i.path[0])] ?? String(i.path[0])}: ${plainFieldProblem(i.message)}`)
        .join("; ");
      redirect(`/settings/branding?error=${encodeURIComponent(detail || "Invalid branding input")}`);
    }

    // The document code is what keeps one tenant's document numbers from
    // colliding with another's — the number columns are globally unique while
    // the counters are per-org — so two orgs must never share it.
    const wantedCode = sanitizeText(parsed.data.quotePrefix);
    const codeRefusal = documentCodeRefusal(wantedCode, (await getDocumentBrandingSettings(saveOrgId)).quotePrefix);
    if (codeRefusal) redirect(`/settings/branding?error=${encodeURIComponent(codeRefusal)}`);
    if (await documentCodeTakenByAnotherOrg(saveOrgId, wantedCode)) {
      redirect(
        `/settings/branding?error=${encodeURIComponent(
          `The document code "${wantedCode.toUpperCase()}" is already used by another workspace. Pick a different one — it has to be unique so your document numbers stay yours.`,
        )}`,
      );
    }

    const bankAccounts = parsePaymentAccounts(parsed.data.paymentAccounts);

    await saveDocumentBrandingSettings(saveOrgId, {
      ...defaultBranding,
      id: "singleton",
      companyName: sanitizeText(parsed.data.companyName),
      companyTagline: sanitizeOptionalText(parsed.data.companyTagline) ?? "",
      companyAddressLine1: sanitizeText(parsed.data.companyAddressLine1),
      companyAddressLine2: sanitizeText(parsed.data.companyAddressLine2),
      companyContacts: sanitizeText(parsed.data.companyContacts),
      companyEmail: sanitizeOptionalText(parsed.data.companyEmail) ?? "",
      companyWebsite: sanitizeOptionalText(parsed.data.companyWebsite) ?? "",
      companyTaxId: sanitizeOptionalText(parsed.data.companyTaxId) ?? "",
      documentTitle: sanitizeText(parsed.data.documentTitle),
      quotePrefix: wantedCode,
      quoteValidityDays: parsed.data.quoteValidityDays,
      sequencePadLength: parsed.data.sequencePadLength,
      vatDefaultApplicable: parsed.data.vatDefaultApplicable === "true",
      vatRatePercent: parsed.data.vatRatePercent,
      vatInclusive: parsed.data.vatInclusive === "true",
      vatLabel: sanitizeText(parsed.data.vatLabel),
      termsText: sanitizeText(parsed.data.termsText),
      footerText: sanitizeText(parsed.data.footerText),
      // Structured accounts are the source of truth; the rendered "Payment To"
      // block (paymentInstructions) is derived from them so the PDFs need no change.
      paymentAccounts: JSON.stringify(bankAccounts),
      paymentInstructions: formatPaymentAccounts(bankAccounts),
      signatureCompanyLabel: sanitizeText(parsed.data.signatureCompanyLabel),
      signatureClientLabel: sanitizeText(parsed.data.signatureClientLabel),
      primaryColor: parsed.data.primaryColor,
      secondaryColor: parsed.data.secondaryColor,
      accentColor: parsed.data.accentColor,
      backgroundColor: parsed.data.backgroundColor,
      surfaceColor: parsed.data.surfaceColor,
      borderColor: parsed.data.borderColor,

      invoiceTemplateKey: resolveTemplateKey({ kind: "INVOICE", requestedKey: parsed.data.invoiceTemplateKey, plan }),
      quotationTemplateKey: resolveTemplateKey({ kind: "QUOTATION", requestedKey: parsed.data.quotationTemplateKey, plan }),
      jobCardTemplateKey: resolveTemplateKey({ kind: "JOB_CARD", requestedKey: parsed.data.jobCardTemplateKey, plan }),
      receiptTemplateKey: resolveTemplateKey({ kind: "RECEIPT", requestedKey: parsed.data.receiptTemplateKey, plan }),
    }, currentUser.id);

    // Prefix/pad drive document numbering; clear the cached config so a change
    // takes effect on the next number allocation instead of after the TTL.
    invalidateOrgNumberConfig(saveOrgId);

    revalidatePath("/settings/branding");
    redirect(flash("/settings/branding?profileSaved=1", "Branding saved"));
  }

  const templateChoices = [
    { label: "Invoice", name: "invoiceTemplateKey", value: selectedInvoiceKey, allowed: invoiceTemplates.allowed, locked: invoiceTemplates.locked },
    { label: "Quotation", name: "quotationTemplateKey", value: selectedQuoteKey, allowed: quotationTemplates.allowed, locked: quotationTemplates.locked },
    { label: "Job card", name: "jobCardTemplateKey", value: selectedJobCardKey, allowed: jobCardTemplates.allowed, locked: jobCardTemplates.locked },
    { label: "Receipt", name: "receiptTemplateKey", value: selectedReceiptKey, allowed: receiptTemplates.allowed, locked: receiptTemplates.locked },
  ];

  const colourChoices = [
    { name: "primaryColor", label: "Main colour", value: settings.primaryColor },
    { name: "secondaryColor", label: "Second colour", value: settings.secondaryColor },
    { name: "accentColor", label: "Highlight colour", value: settings.accentColor },
    { name: "backgroundColor", label: "Page background", value: settings.backgroundColor },
    { name: "surfaceColor", label: "Box background", value: settings.surfaceColor },
    { name: "borderColor", label: "Lines", value: settings.borderColor },
  ];

  return (
    <section className="min-w-0 max-w-4xl space-y-4">
      {params.profileSaved || params.saved || params.error ? (
        <p
          role={params.error ? "alert" : "status"}
          className={`rounded-xl border px-4 py-2.5 text-[0.8125rem] ${params.error ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"}`}
        >
          {params.profileSaved ? "Document settings saved." : null}
          {params.saved ? "Logo updated." : null}
          {params.error ? params.error.replaceAll("+", " ") : null}
        </p>
      ) : null}

      <form action={saveBrandingAction} className="space-y-4 [&_*]:min-w-0">
        {/* Business details: the essentials a starter fills in; everything else
            is tucked into the "More" cards below. */}
        <div className={cardClass}>
          <p className={cardHead}>Business details</p>
          <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
            <div>
              <label htmlFor="brand-companyName" className={labelClass}>Business name <Star /></label>
              <input id="brand-companyName" name="companyName" defaultValue={settings.companyName} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyTagline" className={labelClass}>Tagline</label>
              <input id="brand-companyTagline" name="companyTagline" defaultValue={settings.companyTagline ?? ""} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyAddressLine1" className={labelClass}>Address line 1 <Star /></label>
              <input id="brand-companyAddressLine1" name="companyAddressLine1" defaultValue={settings.companyAddressLine1} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyAddressLine2" className={labelClass}>Address line 2</label>
              <input id="brand-companyAddressLine2" name="companyAddressLine2" defaultValue={settings.companyAddressLine2} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyContacts" className={labelClass}>Phone numbers <Star /></label>
              <input id="brand-companyContacts" name="companyContacts" defaultValue={settings.companyContacts} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyEmail" className={labelClass}>Email</label>
              <input id="brand-companyEmail" name="companyEmail" defaultValue={settings.companyEmail ?? ""} className={field} />
            </div>
            <div>
              <label htmlFor="brand-companyWebsite" className={labelClass}>Website</label>
              <input id="brand-companyWebsite" name="companyWebsite" defaultValue={settings.companyWebsite ?? ""} className={field} />
            </div>
            {/* Printed in the company block on every document. Left blank by an
                org that is not registered, which prints nothing rather than an
                empty label. */}
            <div>
              <label htmlFor="brand-companyTaxId" className={labelClass}>TIN (tax identification number)</label>
              <input id="brand-companyTaxId" name="companyTaxId" defaultValue={settings.companyTaxId ?? ""} className={field} />
            </div>
          </div>
        </div>

        <div className={cardClass}>
          <p className={cardHead}>Bank accounts shown on invoices and receipts</p>
          <BankAccountsEditor initial={parsePaymentAccounts(settings.paymentAccounts)} />
        </div>

        <details className={cardClass}>
          <summary className={summaryClass}>More: document numbers</summary>
          <div className="grid gap-3 border-t border-[var(--line)] px-4 py-3 sm:grid-cols-2">
            <div>
              <label htmlFor="brand-documentTitle" className={labelClass}>Document title <Star /></label>
              <input id="brand-documentTitle" name="documentTitle" defaultValue={settings.documentTitle} className={field} />
            </div>
            <div>
              <label htmlFor="brand-quotePrefix" className={labelClass}>Document code <Star /></label>
              <input id="brand-quotePrefix" name="quotePrefix" defaultValue={settings.quotePrefix} className={field} />
            </div>
            <p className="text-[0.8125rem] text-[var(--ink-muted)] sm:col-span-2">
              The document code starts every quote, invoice, receipt and credit note you
              issue. It has to be different from every other workspace&rsquo;s, so your
              numbers stay yours.
            </p>
            <div>
              <label htmlFor="brand-quoteValidityDays" className={labelClass}>Days a quotation stays valid <Star /></label>
              <input id="brand-quoteValidityDays" type="number" name="quoteValidityDays" defaultValue={settings.quoteValidityDays} className={`${field} tabular-nums`} />
            </div>
            <div>
              <label htmlFor="brand-sequencePadLength" className={labelClass}>Digits in a document number <Star /></label>
              <input id="brand-sequencePadLength" type="number" name="sequencePadLength" defaultValue={settings.sequencePadLength} className={`${field} tabular-nums`} />
            </div>
          </div>
        </details>

        <details className={cardClass}>
          <summary className={summaryClass}>More: document layouts <span className="font-normal text-[var(--ink-muted)]">({planLabel(plan)} plan)</span></summary>
          <div className="grid gap-3 border-t border-[var(--line)] px-4 py-3 sm:grid-cols-2">
            {templateChoices.map(({ label, name, value, allowed, locked }) => (
              <div key={name}>
                <label htmlFor={`brand-${name}`} className={labelClass}>{label}</label>
                <select id={`brand-${name}`} name={name} defaultValue={value} className={field}>
                  {allowed.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  {locked.map((t) => <option key={t.key} value={t.key} disabled>{t.label} (Upgrade to {planLabel(t.minPlan)})</option>)}
                </select>
              </div>
            ))}
          </div>
        </details>

        <details className={cardClass}>
          <summary className={summaryClass}>More: VAT and signatures</summary>
          <div className="grid gap-3 border-t border-[var(--line)] px-4 py-3 sm:grid-cols-2">
            <div>
              <label htmlFor="brand-vatDefaultApplicable" className={labelClass}>Charge VAT on sales</label>
              <select id="brand-vatDefaultApplicable" name="vatDefaultApplicable" defaultValue={settings.vatDefaultApplicable ? "true" : "false"} className={field}>
                <option value="false">No</option>
                <option value="true">Yes</option>
              </select>
            </div>
            <div>
              <label htmlFor="brand-vatInclusive" className={labelClass}>Prices you type in</label>
              <select id="brand-vatInclusive" name="vatInclusive" defaultValue={settings.vatInclusive ? "true" : "false"} className={field}>
                <option value="false">Do not include VAT (it is added on top)</option>
                <option value="true">Already include VAT</option>
              </select>
            </div>
            <div>
              <label htmlFor="brand-vatRatePercent" className={labelClass}>VAT rate (percent) <Star /></label>
              <input id="brand-vatRatePercent" type="number" step="0.01" name="vatRatePercent" defaultValue={settings.vatRatePercent} className={`${field} tabular-nums`} />
            </div>
            <div>
              <label htmlFor="brand-vatLabel" className={labelClass}>Name for VAT on documents <Star /></label>
              <input id="brand-vatLabel" name="vatLabel" defaultValue={settings.vatLabel} className={field} />
            </div>
            <div>
              <label htmlFor="brand-signatureCompanyLabel" className={labelClass}>Words under your signature <Star /></label>
              <input id="brand-signatureCompanyLabel" name="signatureCompanyLabel" defaultValue={settings.signatureCompanyLabel} className={field} />
            </div>
            <div>
              <label htmlFor="brand-signatureClientLabel" className={labelClass}>Words under the client&rsquo;s signature <Star /></label>
              <input id="brand-signatureClientLabel" name="signatureClientLabel" defaultValue={settings.signatureClientLabel} className={field} />
            </div>
          </div>
        </details>

        <details className={cardClass}>
          <summary className={summaryClass}>More: colours</summary>
          <div className="grid gap-3 border-t border-[var(--line)] px-4 py-3 sm:grid-cols-2 lg:grid-cols-3">
            {colourChoices.map(({ name, label, value }) => (
              <div key={name} className="flex items-center gap-2">
                <input type="color" id={`brand-${name}`} name={name} defaultValue={value} className="h-8 w-10 shrink-0 cursor-pointer rounded border border-[var(--line)]" />
                <label htmlFor={`brand-${name}`} className="text-[0.8125rem] font-medium text-[var(--ink)]">{label}</label>
              </div>
            ))}
          </div>
        </details>

        <details className={cardClass}>
          <summary className={summaryClass}>More: terms and footer</summary>
          <div className="space-y-3 border-t border-[var(--line)] px-4 py-3">
            <div>
              <label htmlFor="brand-termsText" className={labelClass}>Terms and conditions printed on documents</label>
              <textarea id="brand-termsText" name="termsText" defaultValue={settings.termsText} className={`${field} min-h-28`} />
              {isShippedDefaultTerms(settings.termsText) ? (
                <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                  Leave as is to print the standard terms for each document. Write your own to use them everywhere.
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="brand-footerText" className={labelClass}>Line at the bottom of each document</label>
              <input id="brand-footerText" name="footerText" defaultValue={settings.footerText} className={field} />
            </div>
          </div>
        </details>

        <SubmitButton pendingLabel="Saving">Save branding</SubmitButton>
      </form>

      <div className={cardClass}>
        <p className={cardHead}>Logo</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Shown on your quotations, invoices and receipts. PNG, JPEG or WebP, up to 2 MB. Wide logos print best.
          </p>

          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Your logo" className="max-h-28 max-w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]" />
          ) : (
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">No logo yet.</p>
          )}

          <form action={uploadLogoAction} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="brand-logo" className={labelClass}>Logo file <Star /></label>
              <input
                id="brand-logo"
                type="file"
                name="logo"
                accept="image/png,image/jpeg,image/webp"
                className={`${field} min-w-0`}
                required
              />
            </div>
            <SubmitButton variant="secondary" pendingLabel="Uploading">Upload logo</SubmitButton>
          </form>

          {settings.companyLogoUrl ? (
            <form action={removeLogoAction}>
              <SubmitButton variant="secondary" size="sm" className="text-red-600 dark:text-red-400" pendingLabel="Removing">
                Remove logo
              </SubmitButton>
            </form>
          ) : null}
        </div>
      </div>
    </section>
  );
}
