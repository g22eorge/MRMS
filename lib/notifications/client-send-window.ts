/**
 * When an automatic client message may go (owner 2026-12-08, finding 73).
 *
 * - Automatic messages go between 8am and 8pm in the business's own time zone
 *   (Kampala for Eagle). One raised outside those hours waits for 8am.
 * - Status changes on one job within 10 minutes send only the last: a status
 *   message still waiting is replaced by the newer one, and one that follows a
 *   status message sent less than 10 minutes ago waits until those 10 minutes
 *   are up, so a run of quick changes reaches the client once.
 *
 * Messages staff send by hand (documents, replies, test sends) do not come
 * here and go at once.
 */
import type { OutboundMessageChannel } from "@prisma/client";

import { loadOrgZone } from "@/lib/org-zone";
import { closeReplacedMessages } from "@/lib/notifications/whatsapp-outbox";
import { prisma } from "@/lib/prisma";
import { zonedInstant, zonedParts } from "@/lib/zoned-time";

export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 20;
export const STATUS_MERGE_MINUTES = 10;

/** The first moment at or after `at` inside the sending hours in `zone`. */
export function nextInWindow(at: Date, zone: string): Date {
  const p = zonedParts(at, zone);
  if (p.hour >= SEND_FROM_HOUR && p.hour < SEND_UNTIL_HOUR) return at;
  const today8 = zonedInstant(p.year, p.month, p.day, SEND_FROM_HOUR, 0, 0, 0, zone);
  if (p.hour < SEND_FROM_HOUR) return today8;
  // After 8pm: 8am the next day. Noon avoids any daylight-saving edge.
  const tomorrow = zonedParts(new Date(zonedInstant(p.year, p.month, p.day, 12, 0, 0, 0, zone).getTime() + 24 * 3600_000), zone);
  return zonedInstant(tomorrow.year, tomorrow.month, tomorrow.day, SEND_FROM_HOUR, 0, 0, 0, zone);
}

/** `sendAt` for an automatic message: undefined when it may go now. */
export async function automaticSendAt(orgId: string, at: Date = new Date(), now: Date = new Date()): Promise<Date | undefined> {
  const when = nextInWindow(at, await loadOrgZone(orgId));
  return when.getTime() > now.getTime() + 1000 ? when : undefined;
}

/** Status messages carry their status in templateVars; this finds them. */
const STATUS_MESSAGE = { templateVars: { contains: '"newStatus"' } };

/**
 * `sendAt` for a job's status message on one channel, merging quick changes.
 * Replaces (closes) a status message for the job still waiting to go.
 */
export async function statusMessageSendAt(
  input: { orgId: string; jobId: string; channel: OutboundMessageChannel },
  now: Date = new Date(),
): Promise<Date | undefined> {
  const { orgId, jobId, channel } = input;
  const mergeFrom = new Date(now.getTime() - STATUS_MERGE_MINUTES * 60_000);

  const waiting = await prisma.outboundMessage.findMany({
    where: { orgId, jobId, channel, status: "PENDING", nextAttemptAt: { gt: now }, lockedAt: null, ...STATUS_MESSAGE },
    select: { id: true, nextAttemptAt: true },
  });
  let base = now;
  if (waiting.length > 0) {
    await closeReplacedMessages(waiting.map((w) => w.id));
    base = new Date(Math.min(...waiting.map((w) => w.nextAttemptAt.getTime())));
  } else {
    const recent = await prisma.outboundMessage.findFirst({
      where: { orgId, jobId, channel, createdAt: { gte: mergeFrom }, status: { notIn: ["DEAD", "PREVIEW"] }, ...STATUS_MESSAGE },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (recent) base = new Date(recent.createdAt.getTime() + STATUS_MERGE_MINUTES * 60_000);
  }
  return automaticSendAt(orgId, base, now);
}
