import { createElement } from "react";
import { deviceTypeLabel } from "@/lib/jobs/intake-options";
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDate, formatEATDocDateTime } from "@/lib/date-eat";
import { promisedAt } from "@/lib/jobs/overdue";
import { can } from "@/lib/permissions";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { linkOriginForOrg } from "@/lib/org-links";
import { compactText, compactListText, prettyEnum, resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { collectionTerms } from "@/lib/pdf/pdf-text";
import { JobCardTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";
import { printedDeviceName } from "@/lib/jobs/device-name";
import { clientCollects, loadOrgTrade } from "@/lib/trades/org-trade";
import { intakeAnswerRows } from "@/lib/trades/intake";
import { currentStage } from "@/lib/trades/stage-moves";
import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";

export type GenerateJobCardResult =
  | { ok: true; buffer: Buffer; filename: string; documentNumber: string; clientPhone: string }
  | { ok: false; error: string };

export type GenerateJobCardOptions = {
  logAudit?: boolean;
  /**
   * Print the estimated cost. Left out, it follows the role of the person
   * making the card (the same rule as seeing the approved cost on a job), so
   * a card made by someone who may not see prices never carries one. A caller
   * that knows the person's extra permissions passes the answer itself.
   */
  showPrices?: boolean;
};

export async function generateJobCardBuffer(
  jobId: string,
  staffName: string,
  staffRole: string,
  staffUserId?: string,
  expectedOrgId?: string,
  options: GenerateJobCardOptions = {},
): Promise<GenerateJobCardResult> {
  // External technicians never see a price, whatever the caller asked for.
  const showPrices = staffRole !== "TECHNICIAN_EXTERNAL"
    && (options.showPrices ?? can.viewApprovedCost({ role: staffRole as never }));

  const job = await prisma.job.findUnique({
    where: expectedOrgId ? { id: jobId, orgId: expectedOrgId } : { id: jobId },
    select: {
      id: true, jobNumber: true, status: true, stageKey: true, intakeDetails: true,
      orgId: true,
      deviceType: true, brand: true, model: true, serialOrImei: true,
      accessories: true, physicalNotes: true, issueDescription: true,
      diagnosisNotes: true, externalDiagnosis: true,
      recommendationOption: true, partsNeeded: true,
      repairTimeline: true, technicianNotes: true, workDone: true,
      receivedAt: true, timelineMinMinutes: true, timelineMaxMinutes: true,
      // The price is read only for someone who may see it.
      ...(showPrices ? { clientBill: true } : {}),
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
    },
  });

  if (!job) return { ok: false, error: "Job not found" };

  const orgId = job.orgId ?? undefined;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, baseCurrency: true, trackingLinksEnabled: true } }).catch(() => null) : null;
  const branding = await getDocumentBrandingSettings(orgId);
  const templateKey = resolveTemplateKey({
    kind: "JOB_CARD",
    requestedKey: (branding as unknown as { jobCardTemplateKey?: string | null }).jobCardTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const JobCardDoc = JobCardTemplateComponent(templateKey);
  // A business with a trade prints its own words and intake answers (lib/trades).
  const orgTrade = orgId ? await loadOrgTrade(orgId).catch(() => null) : null;
  const trade = orgTrade && orgTrade.template.key !== DEFAULT_TRADE_KEY
    ? {
        item: orgTrade.template.words.item,
        worker: orgTrade.template.words.worker,
        rows: intakeAnswerRows(orgTrade.template.intakeFields, job.intakeDetails).map((r) => ({ label: r.label, value: compactText(r.value, 45) })),
      }
    : null;
  const stageLabel = orgTrade?.stages && job.status !== "CLOSED"
    ? currentStage(orgTrade.stages, { status: job.status, stageKey: job.stageKey })?.label ?? null
    : null;
  const logoUrl = await resolveInvoiceLogo(orgId);
  const documentNumber = `JC-${job.jobNumber}`;
  const baseUrl = linkOriginForOrg(orgId);
  // The same public page the status messages link to (/status/<job number>),
  // slashes left readable, and only where the business sends tracking links.
  const trackingUrl = baseUrl && (org?.trackingLinksEnabled ?? true)
    ? `${baseUrl}/status/${encodeURIComponent(job.jobNumber).replace(/%2F/gi, "/")}`
    : "";
  const statusQrDataUrl = baseUrl
    ? await QRCode.toDataURL(`${baseUrl}/status/${job.jobNumber}`, { width: 120, margin: 1 }).catch(() => undefined)
    : undefined;

  const bill = showPrices ? (job as { clientBill?: number | null }).clientBill ?? null : null;
  const estimatedCost = typeof bill === "number" && bill > 0
    ? formatMoney(bill, normalizeCurrency(org?.baseCurrency, "UGX"))
    : null;
  // The promised time when the technician gave one in minutes; else the
  // timeline as it was written.
  const promised = promisedAt({ status: job.status, receivedAt: job.receivedAt, timelineMinMinutes: job.timelineMinMinutes, timelineMaxMinutes: job.timelineMaxMinutes });
  const expectedBy = promised ? formatEATDocDateTime(promised) : compactText(job.repairTimeline, 40) || null;

  if (staffUserId && options.logAudit !== false) {
    await jobHistoryWrite(prisma, {
        jobId: job.id, userId: staffUserId,
        action: "JOB_CARD_GENERATED",
        detail: JSON.stringify({ documentNumber }),
        orgId: job.orgId,
      }).catch(() => null);
  }

  const docElement = createElement(JobCardDoc as never, {
    companyName: branding.companyName,
    companyTagline: branding.companyTagline ?? "",
    companyAddressLine1: branding.companyAddressLine1,
    companyAddressLine2: branding.companyAddressLine2,
    companyContacts: branding.companyContacts,
    companyEmail: branding.companyEmail ?? "",
    companyWebsite: branding.companyWebsite ?? "",
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl,
    documentNumber,
    dateIssued: formatEATDocDate(job.receivedAt),
    repairId: job.jobNumber,
    preparedByName: staffName,
    preparedByRole: staffRole,
    clientName: job.client.fullName,
    clientPhone: job.client.phone,
    clientEmail: compactText(job.client.email, 36),
    clientOrganization: compactText(job.client.organization, 40),
    clientAddress: compactText(job.client.address, 60),
    clientAccountNumber: job.client.accountNumber ?? null,
    deviceType: deviceTypeLabel(job.deviceType),
    deviceLabel: compactText(orgTrade?.stages ? (job.model || job.brand) : printedDeviceName(job.brand, job.model), 45),
    serialOrImei: compactText(job.serialOrImei, 30),
    accessories: compactText(job.accessories, 45),
    physicalCondition: compactText(job.physicalNotes, 45),
    customerIssue: compactText(job.issueDescription, 85),
    diagnosisSummary: compactListText(job.diagnosisNotes ?? job.externalDiagnosis, 180),
    partsNeeded: compactListText(job.partsNeeded, 180),
    technicianNotes: compactListText(job.technicianNotes, 180),
    status: stageLabel ?? prettyEnum(job.status),
    footerText: branding.footerText,
    signatureCompanyLabel: branding.signatureCompanyLabel,
    signatureClientLabel: branding.signatureClientLabel,
    statusQrDataUrl,
    estimatedCost,
    expectedBy,
    // A trade whose jobs carry no item (clearing) prints no collection terms.
    collectionTerms: collectionTerms(
      branding.termsText,
      orgTrade && orgTrade.template.key !== DEFAULT_TRADE_KEY
        ? orgTrade.template.hasItem && clientCollects(orgTrade.template) ? { item: orgTrade.template.words.item, items: orgTrade.template.words.items } : null
        : undefined,
    ),
    trackingUrl: trackingUrl || null,
    trade,
  });

  const pdf = await renderToBuffer(docElement as never);
  return {
    ok: true,
    buffer: Buffer.from(pdf),
    filename: safePdfFilename(`job-card-${job.jobNumber}.pdf`),
    documentNumber,
    clientPhone: job.client.phone,
  };
}
