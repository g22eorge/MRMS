import { prisma } from "@/lib/prisma";
import { documentPdfUrl } from "@/lib/notifications/share-document";
import { sendMessage, type SendMessageResult } from "@/lib/notifications/whatsapp-outbox";
import { loadScreenWords } from "@/lib/trades/screen-words";

/**
 * Tell a customer that staff have replied to them in the portal. Until this
 * existed the reply sat in the portal and the customer saw it only if they
 * happened to sign in.
 *
 * WhatsApp when the customer has a phone number, otherwise email (owner
 * decision, 2026-12-03); email is also tried when WhatsApp fails at once.
 * Sent through the outbox and linked to the job, so the attempt shows on the
 * job's Messages tab whether or not it was delivered.
 *
 * Several replies in a row are one notice: nothing is sent when the customer
 * was told about a reply on this job in the last few minutes.
 */
const QUIET_MINUTES = 5;

export type PortalReplyNotice = { status: "SENT" | "QUEUED" | "FAILED" | "SKIPPED"; channel?: "WHATSAPP" | "EMAIL"; reason?: string };

export async function notifyClientOfPortalReply(input: { orgId: string; jobId: string; body: string }): Promise<PortalReplyNotice> {
  const { orgId, jobId } = input;
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: {
      jobNumber: true,
      org: { select: { name: true } },
      client: { select: { fullName: true, phone: true, email: true } },
    },
  });
  const client = job?.client;
  if (!job || !client) return { status: "SKIPPED", reason: "no client on the job" };
  const phone = client.phone?.trim() || null;
  const email = client.email?.trim() || null;
  if (!phone && !email) return { status: "SKIPPED", reason: "no phone number or email address" };

  const recent = await prisma.outboundMessage.findFirst({
    where: { orgId, jobId, templateKey: PORTAL_REPLY_KEY, createdAt: { gte: new Date(Date.now() - QUIET_MINUTES * 60_000) } },
    select: { id: true },
  });
  if (recent) return { status: "SKIPPED", reason: "already told a moment ago" };

  // The link only for a customer who can sign in to the portal.
  const account = await prisma.portalUser.findFirst({
    where: { orgId, isActive: true, OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
    select: { id: true },
  });
  const excerpt = input.body.length > 300 ? `${input.body.slice(0, 297)}...` : input.body;
  // A trade's job is a job; repair keeps the word its clients know.
  const { work, staged } = await loadScreenWords(orgId);
  const shop = job.org?.name ?? (staged ? "The team" : "The repair team");
  const text = [
    `Hi ${client.fullName}, ${shop} replied about your ${work} ${job.jobNumber}:`,
    "",
    `"${excerpt}"`,
    ...(account ? ["", `Read and reply here: ${documentPdfUrl(`/portal/repairs/${jobId}`, orgId)}`] : []),
  ].join("\n");
  const common = { orgId, jobId, body: text, type: "STAFF_REPLY" as const, templateKey: PORTAL_REPLY_KEY };

  let whatsapp: SendMessageResult | null = null;
  if (phone) {
    // Closed on failure when there is an email to fall back to, so the retry
    // sweep cannot deliver it later as a second notice.
    whatsapp = await sendMessage({ channel: "WHATSAPP", to: phone, ...common, onFailure: email ? "dead" : "retry" });
    if (whatsapp.status !== "FAILED" || !email) return { status: whatsapp.status === "PREVIEW" ? "QUEUED" : whatsapp.status, channel: "WHATSAPP", reason: whatsapp.error };
  }
  const sent = await sendMessage({ channel: "EMAIL", to: email as string, subject: `A reply about your ${work} ${job.jobNumber}`, ...common });
  return { status: sent.status === "PREVIEW" ? "QUEUED" : sent.status, channel: "EMAIL", reason: sent.error };
}

export const PORTAL_REPLY_KEY = "PORTAL_STAFF_REPLY";
