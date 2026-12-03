import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";

import { formatEATDocDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { compactText, compactListText, prettyEnum, resolvePdfLogo } from "@/lib/pdf/pdf-utils";
import { JobCardTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

export type GenerateJobCardResult =
  | { ok: true; buffer: Buffer; filename: string; documentNumber: string; clientPhone: string }
  | { ok: false; error: string };

export type GenerateJobCardOptions = {
  logAudit?: boolean;
};

export async function generateJobCardBuffer(
  jobId: string,
  staffName: string,
  staffRole: string,
  staffUserId?: string,
  expectedOrgId?: string,
  options: GenerateJobCardOptions = {},
): Promise<GenerateJobCardResult> {
  const job = await prisma.job.findUnique({
    where: expectedOrgId ? { id: jobId, orgId: expectedOrgId } : { id: jobId },
    select: {
      id: true, jobNumber: true, status: true,
      orgId: true,
      deviceType: true, brand: true, model: true, serialOrImei: true,
      accessories: true, physicalNotes: true, issueDescription: true,
      diagnosisNotes: true, externalDiagnosis: true,
      recommendationOption: true, partsNeeded: true,
      repairTimeline: true, technicianNotes: true, workDone: true,
      receivedAt: true,
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
    },
  });

  if (!job) return { ok: false, error: "Job not found" };

  const orgId = job.orgId ?? undefined;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true } }).catch(() => null) : null;
  const branding = await getDocumentBrandingSettings(orgId);
  const templateKey = resolveTemplateKey({
    kind: "JOB_CARD",
    requestedKey: (branding as unknown as { jobCardTemplateKey?: string | null }).jobCardTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const JobCardDoc = JobCardTemplateComponent(templateKey);
  const logoUrl = await resolvePdfLogo();
  const documentNumber = `JC-${job.jobNumber}`;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const statusQrDataUrl = baseUrl
    ? await QRCode.toDataURL(`${baseUrl}/status/${job.jobNumber}`, { width: 120, margin: 1 }).catch(() => undefined)
    : undefined;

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
    deviceType: prettyEnum(job.deviceType),
    deviceLabel: compactText(`${job.brand} ${job.model}`, 45),
    serialOrImei: compactText(job.serialOrImei, 30),
    accessories: compactText(job.accessories, 45),
    physicalCondition: compactText(job.physicalNotes, 45),
    customerIssue: compactText(job.issueDescription, 85),
    diagnosisSummary: compactListText(job.diagnosisNotes ?? job.externalDiagnosis, 180),
    partsNeeded: compactListText(job.partsNeeded, 180),
    technicianNotes: compactListText(job.technicianNotes, 180),
    status: prettyEnum(job.status),
    footerText: branding.footerText,
    signatureCompanyLabel: branding.signatureCompanyLabel,
    signatureClientLabel: branding.signatureClientLabel,
    statusQrDataUrl,
  });

  const pdf = await renderToBuffer(docElement as never);
  return {
    ok: true,
    buffer: Buffer.from(pdf),
    filename: `job-card-${job.jobNumber}.pdf`,
    documentNumber,
    clientPhone: job.client.phone,
  };
}
