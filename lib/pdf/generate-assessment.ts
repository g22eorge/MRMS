import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";

import { prisma } from "@/lib/prisma";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { resolveInvoiceLogo, compactText, prettyEnum } from "@/lib/pdf/pdf-utils";
import { AssessmentReportDocument, type ScopeRow, type CostRow } from "@/lib/pdf/AssessmentReportDocument";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { printedDeviceName } from "@/lib/jobs/device-name";

export type GenerateAssessmentResult =
  | { ok: true; buffer: Buffer; filename: string }
  | { ok: false; error: string };

const paras = (t?: string | null) =>
  (t ?? "").split(/\n{2,}|\r?\n/).map((p) => p.trim()).filter(Boolean);

/**
 * Keep whole sentences from `items` up to a character budget, without cutting
 * mid-word. Used to hold a single-component report to one page while still
 * reading as complete prose. Multi-component reports skip this and run full.
 */
function clampParas(items: string[], maxChars: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const p of items) {
    if (used >= maxChars) break;
    const remaining = maxChars - used;
    if (p.length <= remaining) {
      out.push(p);
      used += p.length + 1;
      continue;
    }
    const slice = p.slice(0, remaining);
    const stop = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
    const cut = stop > 40 ? slice.slice(0, stop + 1) : slice.replace(/\s+\S*$/, "").trim();
    if (cut) out.push(cut);
    break;
  }
  return out.length ? out : items.slice(0, 1);
}

/**
 * Render the branded Hardware Assessment & Repair Report PDF for a job.
 * `requireClientVisible` gates it to a published (CLIENT) report — used by the
 * portal so a customer can only download a report staff have approved.
 */
/**
 * Has the device been handed back yet?
 *
 * An assessment report is issued at two very different moments: before the work,
 * to get the customer to approve a quote, and after it, as the record of what
 * was done. The standing note has to read correctly in both — promising testing
 * that already happened reads as sloppy, and claiming testing that has not
 * happened is a false statement to a customer.
 *
 * The line is drawn at handover, not at repair: testing is done with the
 * customer present, so a job waiting to be collected has been repaired but not
 * yet tested, and still reads in the future.
 */
const HANDED_OVER_STATUSES = new Set<string>(FINISHED_JOB_STATUSES);

function testingNote(status: string | null | undefined): string {
  return HANDED_OVER_STATUSES.has(String(status ?? ""))
    ? "The system was fully tested after repair and confirmed to be operating normally."
    : "The system will be fully tested after repair to confirm normal operation.";
}

/** "We cannot guarantee your data" and "does not warrant replacing" are not warranties. */
const STATES_A_WARRANTY = /\bwarrant(?:y|ies)\b|\b(?:day|week|month|year)s?[- ]guarantee\b/i;

/**
 * The paragraphs under "Warranty & Support". `clamp` shortens the notes to keep
 * the report to one page; notes that state a warranty are never shortened, as
 * the cut could drop that statement.
 *
 * A warranty set on the job is the most specific, so it is what prints. Without
 * one the business's own wording prints, unless the report's notes already
 * speak of a warranty: two statements side by side could contradict each other.
 * A business that has stated no warranty has none claimed for it.
 */
export function warrantyParagraphs(params: {
  notes: string[];
  status: string | null | undefined;
  jobWarranty: { months: number; expiresAt: Date } | null;
  businessWarranty: string;
  clamp?: boolean;
}): string[] {
  const { jobWarranty } = params;
  const statesWarranty = params.notes.some((note) => STATES_A_WARRANTY.test(note));
  const notes = params.clamp && !statesWarranty ? clampParas(params.notes, 300) : params.notes;
  if (jobWarranty) {
    return [...notes, `This repair carries a ${jobWarranty.months}-month warranty, valid until ${formatEATDocDate(jobWarranty.expiresAt)}.`];
  }
  const out = notes.length > 0 ? [...notes] : [testingNote(params.status)];
  if (!statesWarranty) out.push(...paras(params.businessWarranty));
  return out;
}

export async function generateAssessmentBuffer(params: {
  orgId: string;
  jobId: string;
  requireClientVisible?: boolean;
}): Promise<GenerateAssessmentResult> {
  const { orgId, jobId } = params;

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: {
      jobNumber: true, status: true, issueDescription: true, brand: true, model: true, deviceType: true,
      diagnosisNotes: true, externalDiagnosis: true, partsNeeded: true, recommendedRepair: true, workDone: true, clientBill: true,
      warrantyMonths: true, warrantyExpiresAt: true,
      client: { select: { fullName: true, organization: true, address: true, accountNumber: true } },
      quotations: {
        // A draft was never sent and a void one was withdrawn: neither is the
        // price the client was given (finding 61).
        where: { status: { notIn: ["DRAFT", "VOID"] } },
        orderBy: { createdAt: "desc" }, take: 1,
        select: { totalAmount: true, currency: true, status: true, items: { select: { description: true, quantity: true, lineTotal: true } } },
      },
    },
  });
  if (!job) return { ok: false, error: "Repair not found" };

  // The report requires the diagnosis and repair details to be completed first.
  // Parts are optional — a report can still be produced without them. "Diagnosis"
  // and "repair details" each live in more than one field depending on the
  // workflow (in-house vs external, recommendation vs work done).
  const hasDiagnosis = Boolean(((job.diagnosisNotes ?? "") + (job.externalDiagnosis ?? "")).trim());
  const hasRepairDetails = Boolean(((job.recommendedRepair ?? "") + (job.workDone ?? "")).trim());
  if (!hasDiagnosis || !hasRepairDetails) {
    return { ok: false, error: "Complete the diagnosis and repair details before the report can be downloaded (parts are optional)." };
  }

  const report = await prisma.diagnosisReport.findFirst({
    where: {
      orgId, jobId,
      ...(params.requireClientVisible ? { NOT: { visibility: "INTERNAL" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    select: { summary: true, findings: true, recommendedWork: true, riskNotes: true },
  });
  if (!report) {
    return { ok: false, error: params.requireClientVisible ? "No published assessment report is available yet" : "No assessment report exists for this repair" };
  }

  const branding = await getDocumentBrandingSettings(orgId);
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }).catch(() => null);
  const currency = normalizeCurrency(org?.baseCurrency, "UGX");
  const logoUrl = await resolveInvoiceLogo(orgId);

  // Component count drives length: the report is held to a single page for a
  // single-component estimate, and only allowed to run longer when the estimate
  // spans more than one component (multiple quote line items or parts).
  // Technicians write "NA", "none" or "-" when no part is needed; that is the
  // absence of a part, not a component called "NA" in the repair scope.
  const NO_PART = /^(n\/?a|none|nil|no parts?|-+)$/i;
  const partLines = (job.partsNeeded ?? "").split(/\r?\n|,/).map((p) => p.trim()).filter((p) => p && !NO_PART.test(p));
  const quote = job.quotations[0];
  const componentCount = quote && quote.items.length > 0 ? quote.items.length : partLines.length;
  const multiComponent = componentCount > 1;

  // ── Section 1: findings (fall back to summary if empty) ──
  const findingsRaw = paras(report.findings).length > 0 ? paras(report.findings) : paras(report.summary);
  const findings = multiComponent ? findingsRaw : clampParas(findingsRaw, 560);

  // ── Section 2: repair scope (from parts, else a single derived row) + lead ──
  const repairScope: ScopeRow[] = partLines.length > 0
    ? partLines.map((p) => ({ component: p, specification: "Replacement / repair as assessed" }))
    : (report.recommendedWork
        ? [{ component: printedDeviceName(job.brand, job.model) || "Device", specification: "Repair as detailed in the recommended solution above." }]
        : []);
  const recommendedSolution = multiComponent
    ? compactText(report.recommendedWork, 600)
    : clampParas(paras(report.recommendedWork), 320).join(" ");

  // ── Section 3: repair recommendation — shown only on multi-component reports (kept off the single page) ──
  const repairRecommendation = multiComponent && paras(report.findings).length > 0
    ? compactText(report.summary, 400) || undefined
    : undefined;

  // ── Section 4: estimated cost ──
  let costRows: CostRow[];
  let totalCostValue: string;
  const qCurrency = normalizeCurrency(quote?.currency, currency);
  if (quote && quote.totalAmount > 0 && quote.items.length > 0) {
    costRows = quote.items.map((it) => ({ description: it.description, amount: formatMoney(it.lineTotal, qCurrency) }));
    totalCostValue = formatMoney(quote.totalAmount, qCurrency);
  } else if (quote && quote.totalAmount > 0) {
    costRows = [{ description: "Repair service", amount: formatMoney(quote.totalAmount, qCurrency) }];
    totalCostValue = formatMoney(quote.totalAmount, qCurrency);
  } else if ((job.clientBill ?? 0) > 0) {
    costRows = [{ description: "Repair service", amount: formatMoney(job.clientBill!, currency) }];
    totalCostValue = formatMoney(job.clientBill!, currency);
  } else {
    costRows = [
      { description: repairScope[0]?.component ?? "Repair service", amount: "Pending" },
      { description: "Labour & Installation", amount: "Included / As per service agreement" },
    ];
    totalCostValue = "Pending – awaiting supplier quotation";
  }

  // ── Section 5: warranty & support ──
  const warranty = warrantyParagraphs({
    notes: paras(report.riskNotes),
    clamp: !multiComponent,
    status: job.status,
    jobWarranty: job.warrantyExpiresAt && job.warrantyMonths ? { months: job.warrantyMonths, expiresAt: job.warrantyExpiresAt } : null,
    businessWarranty: branding.repairWarrantyText,
  });

  // Newline separated: the document gives each street line its own row.
  const address = [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n");
  const footerText = [branding.companyName, branding.companyEmail || branding.companyWebsite, address.replace(/\n/g, ", ")]
    .filter(Boolean).join("  |  ");

  const element = createElement(AssessmentReportDocument, {
    companyName: branding.companyName,
    companyTagline: branding.companyTagline ?? "",
    companyAddress: address,
    companyContacts: branding.companyContacts ?? "",
    companyEmail: branding.companyEmail ?? "",
    companyWebsite: branding.companyWebsite ?? "",
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl,
    jobNumber: job.jobNumber,
    preparedForName: job.client?.fullName ?? "",
    preparedForOrg: compactText(job.client?.organization, 60),
    preparedForAddress: job.client?.address ?? null,
    preparedForAccountNumber: job.client?.accountNumber ?? null,
    deviceIssue: compactText(job.issueDescription, 120) || `${prettyEnum(job.deviceType)} repair`,
    findings: findings.length > 0 ? findings : ["Assessment completed. Details available on request."],
    recommendedSolution,
    repairScope,
    repairRecommendation,
    costRows,
    totalCostLabel: "Total Replacement Cost:",
    totalCostValue,
    warranty,
    preparedByOrg: branding.companyName,
    preparedByDept: "Technical Department",
    dateText: formatEATDocDate(new Date()),
    footerText,
  });

  const buffer = await renderToBuffer(element as never);
  return { ok: true, buffer, filename: `assessment-${job.jobNumber}.pdf` };
}
