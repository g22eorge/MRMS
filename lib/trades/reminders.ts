import type { JobStatus } from "@prisma/client";

import { clientStatusWhatsAppEnabled } from "@/lib/notifications/client-messages";
import { businessNameFor, signedBy } from "@/lib/notifications/client-words";
import { automaticSendAt } from "@/lib/notifications/client-send-window";
import { cancelScheduledMessages, sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { renderCommunicationTemplate } from "@/lib/notifications/templates";
import { formatEATMediumDate } from "@/lib/date-eat";
import { loadOrgZone } from "@/lib/org-zone";
import { prisma } from "@/lib/prisma";
import { loadOrgTrade } from "./org-trade";
import { clientWordsFor } from "./client-words";
import { tradeWorkspace } from "./workspace";

/**
 * Messages a trade sends its client on its own (trade workspaces):
 *
 * - a service reminder, scheduled when a job is handed over, a week before its
 *   next service falls due (a generator's three months, an installer's six);
 *   a new job booked for the same item calls it off;
 * - a note when an appointment is booked (a tailor's fitting).
 *
 * Both go through the outbox like every client message, and only where the
 * business sends clients WhatsApp updates.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** When the reminder goes: a week before the next service. */
export function serviceReminderAt(finishedAt: Date, months: number): Date {
  const due = new Date(finishedAt);
  due.setMonth(due.getMonth() + months);
  return new Date(due.getTime() - WEEK_MS);
}

/** Schedule the service reminder for a job just handed over, if its trade services. */
export async function scheduleServiceReminder(orgId: string, jobId: string, to: JobStatus, now = new Date()): Promise<boolean> {
  if (to !== "COMPLETED" && to !== "DELIVERED") return false;
  const trade = await loadOrgTrade(orgId);
  const months = tradeWorkspace(trade.template.key)?.serviceMonths;
  if (!months || !(await clientStatusWhatsAppEnabled(orgId))) return false;
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: { jobNumber: true, model: true, client: { select: { fullName: true, phone: true } } },
  });
  if (!job?.client?.phone) return false;
  const at = serviceReminderAt(now, months);
  const due = new Date(at.getTime() + WEEK_MS);
  const { item } = clientWordsFor(trade.template);
  const what = job.model ? `${item} (${job.model})` : item;
  const companyName = await businessNameFor(orgId);
  await cancelScheduledMessages({ orgId, jobId, types: ["SERVICE_REMINDER"], channels: ["WHATSAPP"] });
  const dueDate = formatEATMediumDate(due);
  // Months after handover the client has not written in 24 hours, so this
  // needs the trade's approved WhatsApp template (trade-meta-templates).
  const rendered = await renderCommunicationTemplate({
    orgId,
    key: "SERVICE_REMINDER",
    channel: "WHATSAPP",
    variables: { customerName: job.client.fullName, item: what, dueDate, companyName },
    fallback: {
      body: signedBy(
        `Hi ${job.client.fullName}, your ${what} is due for its next service around ${dueDate}. Reply to this message and we will book a time that suits you.`,
        companyName,
      ),
    },
  });
  await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: job.client.phone,
    body: rendered.body,
    sendAt: (await automaticSendAt(orgId, at, now)) ?? at,
    type: "SERVICE_REMINDER",
    jobId,
    provider: "meta",
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  });
  return true;
}

/**
 * A new job for the same item (same client and serial or plate) calls off the
 * reminders of its earlier jobs: the client is already back.
 */
export async function cancelServiceRemindersFor(orgId: string, clientId: string, serial: string | null | undefined, exceptJobId: string): Promise<number> {
  if (!serial) return 0;
  const earlier = await prisma.job.findMany({
    where: { orgId, clientId, serialOrImei: serial, id: { not: exceptJobId } },
    select: { id: true },
    take: 50,
  });
  let n = 0;
  for (const j of earlier) n += await cancelScheduledMessages({ orgId, jobId: j.id, types: ["SERVICE_REMINDER"], channels: ["WHATSAPP"] });
  return n;
}

/** Tell the client their appointment (a fitting) is booked. */
export async function notifyAppointmentBooked(orgId: string, jobId: string, at: Date, what: string): Promise<boolean> {
  if (!(await clientStatusWhatsAppEnabled(orgId))) return false;
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: { jobNumber: true, client: { select: { fullName: true, phone: true } } },
  });
  if (!job?.client?.phone) return false;
  const companyName = await businessNameFor(orgId);
  const zone = await loadOrgZone(orgId);
  const when = `${at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone })} at ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone })}`;
  await cancelScheduledMessages({ orgId, jobId, types: ["APPOINTMENT_BOOKED"], channels: ["WHATSAPP"] });
  const rendered = await renderCommunicationTemplate({
    orgId,
    key: "APPOINTMENT_BOOKED",
    channel: "WHATSAPP",
    variables: { customerName: job.client.fullName, appointment: what, jobNumber: job.jobNumber, when, companyName },
    fallback: { body: signedBy(`Hi ${job.client.fullName}, your ${what} for job ${job.jobNumber} is booked for ${when}. Reply if you need another time.`, companyName) },
  });
  await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: job.client.phone,
    body: rendered.body,
    sendAt: await automaticSendAt(orgId),
    type: "APPOINTMENT_BOOKED",
    jobId,
    provider: "meta",
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  });
  return true;
}
