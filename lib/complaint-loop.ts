/**
 * What happens around a complaint besides saving it: staff are alerted, and
 * the client is told it arrived and, later, how it ended.
 *
 * Every way a complaint is opened (the public form, the client portal, a low
 * rating after delivery) calls complaintOpened, so none of them can forget the
 * alert. Client messages go through the outbox, linked to the job, and are
 * sent even where the business has switched routine client updates off.
 *
 * Nothing here throws: a complaint that was saved stays saved when an alert or
 * a message cannot be written.
 */
import { NotificationType, OutboundMessageType } from "@prisma/client";

import { COMPLAINT_CATEGORY_LABELS } from "@/lib/complaints";
import { feedbackKey } from "@/lib/feedback/token";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { automaticSendAt } from "@/lib/notifications/client-send-window";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { prisma } from "@/lib/prisma";

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").replace(/\/$/, "");
}

/** The page where a client says whether a resolved complaint is settled. */
export function complaintOutcomeUrl(complaint: { id: string; complaintNumber: string }): string {
  const base = appUrl();
  if (!base) return "";
  return `${base}/feedback/outcome?c=${encodeURIComponent(complaint.complaintNumber).replace(/%2F/gi, "/")}&k=${feedbackKey("complaint-outcome", complaint.id)}`;
}

export function complaintReceivedText(input: { clientName: string; complaintNumber: string; shopName: string }): string {
  return [
    `Hi ${input.clientName}, we have received your complaint. Your reference is ${input.complaintNumber}.`,
    "Someone from our team will look into it and come back to you.",
    `- ${input.shopName}`,
  ].join("\n\n");
}

export function complaintResolvedText(input: {
  clientName: string;
  complaintNumber: string;
  resolution: string | null;
  outcomeUrl: string;
  shopName: string;
}): string {
  const blocks = [`Hi ${input.clientName}, your complaint ${input.complaintNumber} has been resolved.`];
  if (input.resolution?.trim()) blocks.push(`What we did: ${input.resolution.trim()}`);
  if (input.outcomeUrl) blocks.push(`Is it settled? Tell us here: ${input.outcomeUrl}`);
  blocks.push(`- ${input.shopName}`);
  return blocks.join("\n\n");
}

async function loadComplaint(orgId: string, complaintId: string) {
  return prisma.complaint.findFirst({
    where: { id: complaintId, orgId },
    select: {
      id: true, complaintNumber: true, category: true, clientName: true, clientPhone: true, resolution: true,
      jobId: true, job: { select: { jobNumber: true } }, org: { select: { name: true } },
    },
  });
}

async function messageClient(orgId: string, complaint: { clientPhone: string; jobId: string | null }, body: string) {
  if (!complaint.clientPhone.trim()) return;
  // Sent whatever the client-updates switch says (owner, 2026-12-06): that
  // switch is for routine status updates, and someone who complained is
  // always told it arrived and how it ended.
  await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: complaint.clientPhone,
    body,
    type: OutboundMessageType.COMPLAINT_UPDATE,
    jobId: complaint.jobId ?? undefined,
    provider: "meta",
    // Within sending hours (finding 73).
    sendAt: await automaticSendAt(orgId),
  });
}

/**
 * Call once, right after a complaint is saved. `messageClient: false` alerts
 * staff only: the public form passes it when the number typed is not the
 * job client's own, so the form cannot be used to message any number.
 */
export async function complaintOpened(orgId: string, complaintId: string, options: { messageClient?: boolean } = {}): Promise<void> {
  try {
    const complaint = await loadComplaint(orgId, complaintId);
    if (!complaint) return;
    const about = complaint.job?.jobNumber ? ` about job ${complaint.job.jobNumber}` : "";
    await alertStaff(orgId, {
      type: NotificationType.COMPLAINT_RECEIVED,
      title: `New complaint: ${complaint.complaintNumber}`,
      message: `${complaint.clientName} raised a complaint${about} (${COMPLAINT_CATEGORY_LABELS[complaint.category] ?? "Other"}).`,
      jobId: complaint.jobId ?? undefined,
    }).catch(() => 0);
    if (options.messageClient === false) return;
    await messageClient(
      orgId,
      complaint,
      complaintReceivedText({ clientName: complaint.clientName, complaintNumber: complaint.complaintNumber, shopName: complaint.org.name }),
    ).catch(() => undefined);
  } catch {
    // The complaint is saved; see the note at the top of this file.
  }
}

/** Call once, when staff move a complaint to Resolved. */
export async function complaintResolved(orgId: string, complaintId: string): Promise<void> {
  try {
    const complaint = await loadComplaint(orgId, complaintId);
    if (!complaint) return;
    await messageClient(
      orgId,
      complaint,
      complaintResolvedText({
        clientName: complaint.clientName,
        complaintNumber: complaint.complaintNumber,
        resolution: complaint.resolution,
        outcomeUrl: complaintOutcomeUrl(complaint),
        shopName: complaint.org.name,
      }),
    ).catch(() => undefined);
  } catch {
    // As above.
  }
}

export type ComplaintOutcomeResult = { ok: true; reopened: boolean } | { ok: false; reason: "not-found" | "not-resolved" | "already-answered" };

/**
 * The client's answer to "is it settled?" after a complaint was resolved, as
 * a rating from 1 to 5. A 1 or 2 reopens the complaint and tells staff; any
 * other answer is saved against it. One answer per complaint.
 */
export async function recordComplaintOutcome(input: { complaintId: string; rating: number; comment: string | null }): Promise<ComplaintOutcomeResult> {
  const complaint = await prisma.complaint.findUnique({
    where: { id: input.complaintId },
    select: { id: true, orgId: true, complaintNumber: true, clientName: true, status: true, ratedAt: true, jobId: true },
  });
  if (!complaint) return { ok: false, reason: "not-found" };
  if (complaint.ratedAt) return { ok: false, reason: "already-answered" };
  if (complaint.status !== "RESOLVED" && complaint.status !== "CLOSED") return { ok: false, reason: "not-resolved" };

  const reopened = input.rating <= 2;
  // ratedAt: null in the where makes two answers at once save only the first.
  const saved = await prisma.complaint.updateMany({
    where: { id: complaint.id, orgId: complaint.orgId, ratedAt: null },
    data: {
      satisfactionRating: input.rating,
      satisfactionComment: input.comment?.trim() || null,
      ratedAt: new Date(),
      ...(reopened ? { status: "INVESTIGATING", resolvedAt: null, closedAt: null } : {}),
    },
  });
  if (saved.count === 0) return { ok: false, reason: "already-answered" };

  if (reopened) {
    await alertStaff(complaint.orgId, {
      type: NotificationType.COMPLAINT_RECEIVED,
      title: `Complaint reopened: ${complaint.complaintNumber}`,
      message: `${complaint.clientName} says it is not settled (rated ${input.rating} out of 5).`,
      jobId: complaint.jobId ?? undefined,
    }).catch(() => 0);
  }
  return { ok: true, reopened };
}
