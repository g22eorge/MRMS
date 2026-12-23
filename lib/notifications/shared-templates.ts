/**
 * The shared client message templates: the wording every business without
 * its own template sends (CommunicationTemplate rows with no orgId). Production
 * holds these rows (migration 20261217120000_rewrite_shared_message_templates).
 * The seed and the staging copy of Duukar write them from this one list, so a
 * test database and staging read what production sends.
 *
 * Server only: it writes through the Prisma client it is given.
 */
import type { OutboundMessageChannel } from "@prisma/client";

import type { Db } from "@/lib/prisma";

export type SharedMessageTemplate = {
  key: string;
  channel: OutboundMessageChannel;
  label: string;
  subject?: string | null;
  body: string;
};

export const SHARED_MESSAGE_TEMPLATES: readonly SharedMessageTemplate[] = [
  {
    key: "REPAIR_REQUEST_CONFIRMATION",
    channel: "WHATSAPP",
    label: "Repair request confirmation",
    body: [
      "Hi {customerName}, thank you for your repair request {requestNumber}.",
      "",
      "We will contact you shortly about bringing the device in and how long the check will take.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "FRONT_DESK_APPROVED",
    channel: "WHATSAPP",
    label: "Repair request accepted",
    body: [
      "Hi {customerName}, we can take your repair request {requestNumber}.",
      "{preferredDropoffDateLine}",
      "",
      "Bring the device in when it suits you.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "FRONT_DESK_REJECTED",
    channel: "WHATSAPP",
    label: "Repair request turned down",
    body: [
      "Hi {customerName}, we are not able to take your repair request {requestNumber} at the moment.",
      "",
      "Please contact us if you would like to know more.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "JOB_CREATED",
    channel: "WHATSAPP",
    label: "Job received",
    body: [
      "Hi {customerName}, we have your device. Its job number is {jobNumber}.",
      "",
      "We will message you as the repair moves on.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "JOB_COMPLETED",
    channel: "WHATSAPP",
    label: "Job completed",
    body: [
      "Hi {customerName}, an update on your repair, job {jobNumber}: {newStatusLabel}.",
      "",
      "Thank you for choosing us.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "JOB_STATUS_UPDATE",
    channel: "WHATSAPP",
    label: "Job status update (WhatsApp)",
    body: [
      "Hi {customerName}, an update on your repair, job {jobNumber}: {newStatusLabel}.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "JOB_STATUS_UPDATE",
    channel: "EMAIL",
    label: "Job status update (email)",
    subject: "Your repair, job {jobNumber}: {newStatusLabel}",
    body: [
      "Hi {customerName},",
      "",
      "An update on your repair, job {jobNumber}: {newStatusLabel}.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "READY_FOR_PICKUP_NUDGE_1",
    channel: "WHATSAPP",
    label: "Ready for collection (reminder 1)",
    body: [
      "Hi {customerName}, a reminder that your device (job {jobNumber}) is ready for collection.",
      "",
      "{companyName}",
    ].join("\n"),
  },
  {
    key: "READY_FOR_PICKUP_NUDGE_2",
    channel: "WHATSAPP",
    label: "Ready for collection (reminder 2)",
    body: [
      "Hi {customerName}, your device (job {jobNumber}) is still waiting for you to collect it.",
      "",
      "If you would like it delivered, reply and we will arrange it.",
      "",
      "{companyName}",
    ].join("\n"),
  },
];

/** The placeholders a template uses, sorted, as the row's variables. */
export function templateVariables(t: Pick<SharedMessageTemplate, "subject" | "body">): string[] {
  return [...new Set(`${t.subject ?? ""}\n${t.body}`.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [])]
    .map((v) => v.replaceAll("{", "").replaceAll("}", ""))
    .sort();
}

/**
 * Adds each shared template that is missing, and changes none that exist:
 * staging's copy then matches production without overwriting an edit made
 * there. Returns how many were added.
 */
export async function addMissingSharedTemplates(db: Pick<Db, "communicationTemplate">): Promise<number> {
  let added = 0;
  for (const t of SHARED_MESSAGE_TEMPLATES) {
    const existing = await db.communicationTemplate.findFirst({ where: { key: t.key, channel: t.channel, orgId: null }, select: { id: true } });
    if (existing) continue;
    const variables = templateVariables(t);
    await db.communicationTemplate.create({
      data: {
        key: t.key,
        channel: t.channel,
        label: t.label,
        subject: t.subject ?? null,
        body: t.body,
        variables: variables.length ? JSON.stringify(variables) : null,
        isActive: true,
      },
    });
    added += 1;
  }
  return added;
}
