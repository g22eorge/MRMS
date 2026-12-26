import { DEFAULT_ALERTS_FROM, clientSenderForOrg, senderNamedForOrg } from "@/lib/notifications/sender";
import { linkOriginForOrg } from "@/lib/org-links";
import type { OutboundMessageType } from "@prisma/client";
import React from "react";

import { prisma, type TxClient } from "@/lib/prisma";
import { orgsWithModule } from "@/lib/module-where";
import { messageProviders } from "@/lib/notifications/providers";
import {
  WHATSAPP_PDF_DOCUMENT_KEY,
  deliverWhatsAppPdfDocument,
  deliverEmailPdfDocument,
  isWhatsAppPdfDocumentRow,
  isEmailPdfDocumentRow,
  parseWhatsAppDocumentVars,
  pdfTemplateOf,
  type WhatsAppDocumentVars,
} from "@/lib/notifications/whatsapp-document-outbox";
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { ASKED_TO_STOP, heldByStop } from "@/lib/notifications/whatsapp-opt-out-rules";
import { whatsappErrorCode } from "@/lib/notifications/meta-error";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { RepairRequestAlertEmail } from "@/emails/RepairRequestAlertEmail";
import { shownDeviceName } from "@/lib/jobs/device-name";

const MAX_ATTEMPTS = 8;
// Longer than the slowest send: a PDF rebuilt, uploaded and sent, each call
// bounded at 30 seconds. At two minutes a slow send lost its lock and the
// next run sent it again (owner, 2026-12-20).
const LOCK_TTL_MS = 10 * 60 * 1000;

function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function getOutboxRetryLimit(defaultLimit = 25) {
  const raw = process.env.OUTBOX_RETRY_LIMIT;
  const n = raw ? Number(raw) : defaultLimit;
  // Keep this bounded to avoid long-running cron executions.
  if (!Number.isFinite(n)) return defaultLimit;
  return Math.max(1, Math.min(200, Math.floor(n)));
}

type DeliveryResult =
  | { ok: true; sent: true }
  | { ok: true; skipped: true }
  | { ok: true; deferred: true }
  | { ok: false; error: string };

function computeNextAttempt(attemptCount: number) {
  // Exponential backoff: 30s, 1m, 2m, 4m, 8m, 16m, 32m, 60m (cap)
  const seconds = Math.min(30 * 2 ** Math.max(0, attemptCount - 1), 60 * 60);
  return new Date(Date.now() + seconds * 1000);
}

type SendCommon = {
  orgId: string;
  type: OutboundMessageType;
  /** The WhatsApp text, or the email body. With an attachment, its caption. */
  body: string;
  repairRequestId?: string;
  jobId?: string;
  /** Set by payment reminders so a chase can be traced to what it chases. */
  invoiceId?: string;
  /** Statements cover a client, not an invoice; this is their dedupe anchor. */
  clientId?: string;
  /** Which rung of the reminder ladder; the dedupe key with invoiceId. */
  reminderStage?: string;
  templateKey?: string;
  /** JSON of the variables the body was rendered from, for the outbox page. */
  templateVars?: string;
  /** Deliver at this time instead of now (nudges, scheduled reminders). */
  sendAt?: Date;
  /**
   * What a failed immediate delivery leaves behind. "retry" (the default)
   * keeps the row FAILED for the retry sweep; "dead" closes it, for senders
   * that retry by themselves and must not have the sweep send it as well.
   */
  onFailure?: "retry" | "dead";
  /**
   * Write the row as PREVIEW and send nothing: what a dry run would have
   * sent, readable on the outbox page. The retry sweep never picks it up.
   */
  preview?: boolean;
  /**
   * A PDF to send with the message. The WhatsApp body or the email subject
   * and body go with it as its caption.
   * - rebuildFromJob: a job document, rebuilt from the job each time it is
   *   delivered, so a failure stays retryable. Needs jobId.
   * - file: a PDF built in memory. It is not stored, so it is sent once, now,
   *   and a failure is final (the row is closed DEAD). No sendAt.
   */
  attachment?: { rebuildFromJob: WhatsAppDocumentVars } | { file: { filename: string; content: Buffer } };
};

export type SendMessageInput =
  | ({
      channel: "WHATSAPP";
      to: string;
      provider?: string;
      /** Send as this Meta-approved template instead of free-form text. */
      metaTemplateName?: string | null;
      metaTemplateLanguage?: string | null;
      /** JSON array of the template's positional parameter values. */
      metaTemplateVars?: string | null;
    } & SendCommon)
  | ({ channel: "EMAIL"; to: string | string[]; subject: string } & SendCommon)
  | ({ channel: "SMS"; to: string } & SendCommon);

/**
 * SENT: the provider accepted it. QUEUED: the row is waiting (scheduled, or
 * another worker holds it). FAILED: not sent; `error` says why, and the row
 * keeps the error for the outbox page. PREVIEW: written, never sent.
 */
export type SendMessageResult = {
  outboxId: string;
  status: "SENT" | "QUEUED" | "FAILED" | "PREVIEW";
  error?: string;
};

/**
 * Send a client WhatsApp or email through the outbox.
 *
 * Writes the OutboundMessage row first, so every attempt is visible on the
 * outbox page and the job's Messages tab, then delivers it straight away
 * unless `sendAt` is in the future. A provider failure is returned, never
 * thrown; a failure to write the row is thrown.
 */
export async function sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
  const file = input.attachment && "file" in input.attachment ? input.attachment.file : null;
  const rebuild = input.attachment && "rebuildFromJob" in input.attachment ? input.attachment.rebuildFromJob : null;
  if (rebuild && !input.jobId) throw new Error("A job document needs the jobId it is rebuilt from");
  if (file && input.sendAt) throw new Error("An in-memory file is sent now; it cannot be scheduled");
  if (input.channel === "SMS" && input.attachment) throw new Error("An SMS cannot carry a file");

  const outboxId = await writeRow(input, { file: Boolean(file), rebuild });
  if (input.preview) return { outboxId, status: "PREVIEW" };
  if (file) return sendFileNow(outboxId, input, file);
  return deliverWrittenRow(outboxId, input.sendAt, input.onFailure ?? "retry");
}

async function writeRow(
  input: SendMessageInput,
  attachment: { file: boolean; rebuild: WhatsAppDocumentVars | null },
): Promise<string> {
  const isEmail = input.channel === "EMAIL";
  const hasAttachment = attachment.file || Boolean(attachment.rebuild);
  const row = await prisma.outboundMessage.create({
    data: {
      channel: input.channel,
      status: input.preview ? "PREVIEW" : "PENDING",
      type: input.type,
      to: Array.isArray(input.to) ? input.to.join(",") : input.to,
      subject: input.channel === "EMAIL" ? input.subject : null,
      body: input.body,
      // A job document carries its build instructions so the retry sweep can
      // rebuild it; an in-memory file has none, and the sweep closes such rows.
      templateKey: hasAttachment ? WHATSAPP_PDF_DOCUMENT_KEY : input.templateKey,
      templateVars: hasAttachment ? (attachment.rebuild ? JSON.stringify(attachment.rebuild) : null) : input.templateVars,
      metaTemplateName: input.channel === "WHATSAPP" ? (input.metaTemplateName ?? null) : null,
      metaTemplateLanguage: input.channel === "WHATSAPP" ? (input.metaTemplateLanguage ?? null) : null,
      metaTemplateVars: input.channel === "WHATSAPP" ? (input.metaTemplateVars ?? null) : null,
      provider: isEmail
        ? "resend"
        : input.channel === "SMS"
          ? "africastalking"
          : (input.provider ?? (hasAttachment ? "meta" : undefined)),
      repairRequestId: input.repairRequestId,
      jobId: input.jobId,
      invoiceId: input.invoiceId,
      clientId: input.clientId,
      reminderStage: input.reminderStage,
      orgId: input.orgId,
      nextAttemptAt: input.sendAt ?? new Date(),
      // Held while an in-memory file is sent, so the sweep cannot take the row.
      lockedAt: attachment.file ? new Date() : null,
    },
    select: { id: true },
  });
  return row.id;
}

async function sendFileNow(
  outboxId: string,
  input: SendMessageInput,
  file: { filename: string; content: Buffer },
): Promise<SendMessageResult> {
  const isEmail = input.channel === "EMAIL";
  const to = Array.isArray(input.to) ? input.to.join(",") : input.to;
  const filename = safePdfFilename(file.filename);
  let sent: { success: boolean; messageId?: string; error?: string; errorCode?: string };
  if (input.channel === "EMAIL") {
    sent = await messageProviders().sendEmail({
      to,
      subject: input.subject,
      text: input.body,
      attachments: [{ filename, content: file.content }],
      from: await clientSenderForOrg(input.orgId),
    });
  } else {
    const cfg = await messageProviders().whatsappConfigFor(input.orgId);
    sent = cfg
      ? await messageProviders().sendWhatsAppPdf(to, { filename, content: file.content }, input.body, cfg, input.channel === "WHATSAPP" ? pdfTemplateOf(input) : null)
      : { success: false, error: "WhatsApp not configured", errorCode: "NOT_CONFIGURED" };
  }

  await prisma.outboundMessage
    .update({
      where: { id: outboxId },
      data: {
        status: sent.success ? "SENT" : "DEAD",
        providerMessageId: sent.messageId ?? null,
        sentAt: sent.success ? new Date() : null,
        lastErrorCode: sent.success ? null : isEmail ? "EMAIL_ERROR" : whatsappErrorCode(sent.errorCode, sent.error),
        lastError: sent.success ? null : (sent.error ?? "Send failed").slice(0, 500),
        attemptCount: 1,
        lastAttemptAt: new Date(),
        lockedAt: null,
      },
    })
    .catch(() => null);

  return sent.success
    ? { outboxId, status: "SENT" }
    : { outboxId, status: "FAILED", error: sent.error ?? "Send failed" };
}

/** Deliver a row already written, unless it is scheduled for later. */
async function deliverWrittenRow(
  outboxId: string,
  sendAt: Date | undefined,
  onFailure: "retry" | "dead",
): Promise<SendMessageResult> {
  if (sendAt && sendAt.getTime() > Date.now()) return { outboxId, status: "QUEUED" };

  const delivery = await deliverOutboundMessage(outboxId).catch(
    (error): DeliveryResult => ({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
  if (delivery.ok) {
    return "sent" in delivery && delivery.sent ? { outboxId, status: "SENT" } : { outboxId, status: "QUEUED" };
  }

  if (onFailure === "dead") {
    await prisma.outboundMessage
      .updateMany({
        where: { id: outboxId, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "DEAD", lockedAt: null },
      })
      .catch(() => null);
  }
  return { outboxId, status: "FAILED", error: delivery.error };
}

export async function deliverOutboundMessage(id: string): Promise<DeliveryResult> {

  const row = await prisma.outboundMessage.findUnique({
    where: { id },
    select: {
      orgId: true,
      id: true, channel: true, status: true, type: true,
      to: true, subject: true, body: true,
      templateKey: true, templateVars: true,
      metaTemplateName: true, metaTemplateLanguage: true, metaTemplateVars: true,
      provider: true, providerMessageId: true,
      attemptCount: true, lastAttemptAt: true, nextAttemptAt: true, sentAt: true,
      lastErrorCode: true, lastError: true, lockedAt: true,
      repairRequestId: true, jobId: true,
    },
  });
  if (!row) return { ok: false, error: "Not found" } satisfies DeliveryResult;
  if (row.status === "SENT" || row.status === "DEAD") return { ok: true, skipped: true } satisfies DeliveryResult;
  if (row.nextAttemptAt && row.nextAttemptAt > new Date()) return { ok: true, deferred: true } satisfies DeliveryResult;

  // Checked when it goes, not when it is written: a reminder may have waited
  // for days. Never tried, so it does not count as a failed message.
  if (row.channel === "WHATSAPP" && row.orgId && heldByStop(row, WHATSAPP_PDF_DOCUMENT_KEY) && (await askedToStop(row.orgId, row.to))) {
    await prisma.outboundMessage.updateMany({
      where: { id, orgId: row.orgId, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "DEAD", lastError: ASKED_TO_STOP, lockedAt: null },
    });
    return { ok: false, error: ASKED_TO_STOP } satisfies DeliveryResult;
  }

  // Config check first (avoid spinning retries when not configured)
  const whatsappCfg = row.channel === "WHATSAPP" ? await messageProviders().whatsappConfigFor(row.orgId ?? undefined) : null;

  if (row.channel === "WHATSAPP" && !whatsappCfg) {
    const attempts = row.attemptCount + 1;
    await prisma.outboundMessage.update({
      where: { id },
      data: {
        status: attempts >= MAX_ATTEMPTS ? "DEAD" : "FAILED",
        lastErrorCode: "NOT_CONFIGURED",
        lastError: "WhatsApp not configured",
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
        nextAttemptAt: computeNextAttempt(1),
        lockedAt: null,
      },
    });
    return { ok: false, error: "WhatsApp not configured" } satisfies DeliveryResult;
  }

  if (row.channel === "EMAIL" && !messageProviders().emailConfigured()) {
    const attempts = row.attemptCount + 1;
    await prisma.outboundMessage.update({
      where: { id },
      data: {
        status: attempts >= MAX_ATTEMPTS ? "DEAD" : "FAILED",
        lastErrorCode: "NOT_CONFIGURED",
        lastError: "Email not configured",
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
        nextAttemptAt: computeNextAttempt(1),
        lockedAt: null,
      },
    });
    return { ok: false, error: "Email not configured" } satisfies DeliveryResult;
  }

  // Acquire lock (best-effort)
  const lockCutoff = new Date(Date.now() - LOCK_TTL_MS);
  const locked = await prisma.outboundMessage.updateMany({
    where: {
      id,
      status: { in: ["PENDING", "FAILED"] },
      OR: [{ lockedAt: null }, { lockedAt: { lt: lockCutoff } }],
    },
    data: { lockedAt: new Date() },
  });

  if (locked.count !== 1) return { ok: true, skipped: true } satisfies DeliveryResult;

  // A PDF row the outbox cannot rebuild (a document shared from its page: no
  // job link, no build instructions) can never succeed here. Close it and keep
  // the error from the original send rather than replacing it.
  if (
    (isWhatsAppPdfDocumentRow(row) || isEmailPdfDocumentRow(row))
    && (!row.jobId || !parseWhatsAppDocumentVars(row.templateVars))
  ) {
    await prisma.outboundMessage.update({
      where: { id },
      data: {
        status: "DEAD",
        lastError: row.lastError ?? "This PDF can't be resent from the outbox; send it again from the document.",
        lockedAt: null,
      },
    });
    return { ok: true, skipped: true } satisfies DeliveryResult;
  }

  const attempt = row.attemptCount + 1;

  const result =
    row.channel === "WHATSAPP" && isWhatsAppPdfDocumentRow(row)
      ? await deliverWhatsAppPdfDocument(row)
      : row.channel === "EMAIL" && isEmailPdfDocumentRow(row)
        ? await deliverEmailPdfDocument(row)
        : row.channel === "WHATSAPP"
          ? row.metaTemplateName
            ? await messageProviders().sendWhatsAppTemplate(
                row.to,
                row.metaTemplateName,
                row.metaTemplateLanguage ?? "en",
                safeJsonArray(row.metaTemplateVars),
                whatsappCfg ?? undefined,
              )
            : await messageProviders().sendWhatsAppText(row.to, row.body, whatsappCfg ?? undefined)
          : row.channel === "SMS"
            ? row.orgId
              ? await messageProviders().sendSms(row.to, row.body, row.orgId)
              : { success: false, error: "An SMS needs its organisation" }
            : await deliverEmail(row);

  if (result.success) {
    await prisma.outboundMessage.update({
      where: { id },
      data: {
        status: "SENT",
        providerMessageId: result.messageId,
        sentAt: new Date(),
        attemptCount: attempt,
        lastAttemptAt: new Date(),
        lastErrorCode: null,
        lastError: null,
        lockedAt: null,
      },
    });
    return { ok: true, sent: true } satisfies DeliveryResult;
  }

  const metaCode = (result as { errorCode?: string }).errorCode;

  // Meta's 133010 ("Account not registered") is about the business's own
  // sending number, not the recipient: it was read as "client not on
  // WhatsApp" and every message was killed on the first try. It is fixed by
  // registering the number with WhatsApp, so these retry like any other
  // failure.
  const nextStatus = attempt >= MAX_ATTEMPTS ? "DEAD" : "FAILED";
  await prisma.outboundMessage.update({
    where: { id },
    data: {
      status: nextStatus,
      attemptCount: attempt,
      lastAttemptAt: new Date(),
      nextAttemptAt: computeNextAttempt(attempt),
      lastErrorCode:
        row.channel === "WHATSAPP"
          ? whatsappErrorCode(metaCode, result.error)
          : row.channel === "SMS"
            ? "SMS_ERROR"
            : "EMAIL_ERROR",
      lastError: result.error?.slice(0, 500) ?? "Unknown error",
      lockedAt: null,
    },
  });
  return { ok: false, error: result.error ?? "Send failed" } satisfies DeliveryResult;
}

export async function deliverOutboundMessageForOrg(id: string, orgId: string) {
  const row = await prisma.outboundMessage.findUnique({ where: { id }, select: { id: true, orgId: true } });
  if (!row || row.orgId !== orgId) return { ok: false, error: "Not found" };
  return deliverOutboundMessage(id);
}

async function deliverEmail(row: {
  id: string;
  orgId: string | null;
  to: string;
  subject: string | null;
  body: string;
  type: OutboundMessageType;
  repairRequestId: string | null;
}) {
  const to = row.to.split(",").map((t) => t.trim()).filter(Boolean);

  // Use a dedicated alerts sender domain (Resend verifies sender domains).
  // Set RESEND_ALERTS_FROM to configure the sender address.
  const from =
    (await senderNamedForOrg(row.orgId)) ||
    process.env.RESEND_ALERTS_FROM ||
    DEFAULT_ALERTS_FROM;

  // An email to a client says whose it is, not "Alerts" (design review AH1c).
  // Staff alerts and test sends keep the alerts name.
  if (row.subject && row.orgId && row.type !== "REPAIR_REQUEST_EMAIL_ALERT" && row.type !== "ADMIN_TEST") {
    return messageProviders().sendEmail({ to, subject: row.subject, text: row.body, from: await clientSenderForOrg(row.orgId) });
  }

  // Prefer a structured template when we have the DB id.
  if (row.type === "REPAIR_REQUEST_EMAIL_ALERT" && row.repairRequestId) {
    const request = await prisma.repairRequest.findUnique({
      where: { id: row.repairRequestId },
      select: {
        requestNumber: true,
        createdAt: true,
        customerName: true,
        phone: true,
        email: true,
        deviceType: true,
        brand: true,
        model: true,
        problemDescription: true,
        handoverMethod: true,
      },
    });

    if (request) {
      const appUrl = linkOriginForOrg(row.orgId);
      const intakeUrl = appUrl ? `${appUrl}/intake/${row.repairRequestId}` : null;

      const subject = `New Repair Request ${request.requestNumber}`;
      const text = [
        `New repair request: ${request.requestNumber}`,
        `Created: ${request.createdAt.toISOString()}`,
        `Name: ${request.customerName}`,
        `Phone: ${request.phone}`,
        `Email: ${request.email ?? ""}`,
        `Device: ${request.deviceType}`,
        `Brand/Model: ${shownDeviceName(request.brand, request.model) || "not given"}`,
        `Handover: ${request.handoverMethod}`,
        "",
        "Problem:",
        request.problemDescription,
        ...(intakeUrl ? ["", `Intake: ${intakeUrl}`] : []),
      ].join("\n");

      const react = React.createElement(RepairRequestAlertEmail as never, {
        requestNumber: request.requestNumber,
        createdAtISO: request.createdAt.toISOString(),
        customerName: request.customerName,
        phone: request.phone,
        email: request.email,
        deviceType: request.deviceType,
        brand: request.brand,
        model: request.model,
        problemDescription: request.problemDescription,
        handoverMethod: request.handoverMethod,
        intakeUrl,
      });

      return messageProviders().sendEmail({ to, subject, text, react, from });
    }
  }

  // New format stores subject separately; legacy stores "Subject\n\nBody" inside body.
  if (row.subject) {
    return messageProviders().sendEmail({ to, subject: row.subject, text: row.body, from });
  }

  const legacySubject = row.body.split("\n")[0]?.trim() || "A message for you";
  return messageProviders().sendEmail({ to, subject: legacySubject, text: row.body, from });
}

export async function retryDueOutboundMessages(limit = 25, opts?: { orgId?: string }) {
  const lockCutoff = new Date(Date.now() - LOCK_TTL_MS);
  const due = await prisma.outboundMessage.findMany({
    where: {
      ...(opts?.orgId ? { orgId: opts.orgId } : {}),
      status: { in: ["PENDING", "FAILED"] },
      nextAttemptAt: { lte: new Date() },
      AND: [
        { OR: [{ lockedAt: null }, { lockedAt: { lt: lockCutoff } }] },
        // A repair message waits while the business has repairs switched off,
        // as every other scheduled job does (finding 79).
        { OR: [{ jobId: null }, { org: orgsWithModule("JOBS") }] },
        // A business switched off by the platform sends nothing more.
        { org: { isActive: true } },
      ],
    },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
    take: limit,
    select: { id: true },
  });

  let sent = 0;
  let failed = 0;
  for (const item of due) {
    const res = (await deliverOutboundMessage(item.id)) as DeliveryResult;
    if (res.ok && "sent" in res && res.sent) sent += 1;
    if (!res.ok) failed += 1;
  }

  return { ok: true, processed: due.length, sent, failed };
}

/**
 * Record a delivery receipt from the provider (the WhatsApp webhook's status
 * callbacks: sent, delivered, read, failed). It describes what happened after
 * the provider accepted the message and does not affect retrying. Returns how
 * many messages carried that provider id.
 */
export async function recordProviderDeliveryStatus(update: {
  providerMessageId: string;
  status: string;
  at: Date | null;
  errorCode: string | null;
  error: string | null;
}): Promise<number> {
  const result = await prisma.outboundMessage.updateMany({
    where: { providerMessageId: update.providerMessageId },
    data: {
      providerDeliveryStatus: update.status,
      providerDeliveryAt: update.at ?? undefined,
      providerDeliveryErrorCode: update.errorCode ?? undefined,
      providerDeliveryError: update.error ?? undefined,
    },
  });
  return result.count;
}

/**
 * Discard a message from the outbox page: it is closed (DEAD) and never
 * retried. Only within the org, and never a message already sent. Returns
 * whether a message was discarded.
 */
export async function discardMessage(orgId: string, id: string): Promise<boolean> {
  const result = await prisma.outboundMessage.updateMany({
    where: { id, orgId, status: { not: "SENT" } },
    data: { status: "DEAD", nextAttemptAt: new Date(0), lockedAt: null },
  });
  return result.count > 0;
}

/**
 * Cancel messages that are waiting to go out (scheduled or due for a retry)
 * but are no longer wanted, such as ready-for-pickup nudges once the job has
 * moved on. Sent and already-closed messages are left alone. Returns how many
 * were cancelled.
 */
/**
 * Stop every message still waiting for a job, whatever its type: the job was
 * deleted, or moved to another client, so what was queued is for the wrong
 * person or for nothing (finding 78).
 */
export async function cancelPendingJobMessages(orgId: string, jobId: string, why: string): Promise<number> {
  const result = await prisma.outboundMessage.updateMany({
    where: { orgId, jobId, status: { in: ["PENDING", "FAILED"] } },
    data: { status: "DEAD", nextAttemptAt: new Date(0), lockedAt: null, lastError: why },
  });
  return result.count;
}

/**
 * The same for a repair request. A message that also names one of the
 * `keepNumbers` is left to go out: it is about that request too.
 */
export async function cancelPendingRequestMessages(db: Pick<TxClient, "outboundMessage">, orgId: string, repairRequestId: string, keepNumbers: string[], why: string): Promise<number> {
  const result = await db.outboundMessage.updateMany({
    where: {
      orgId, repairRequestId, jobId: null, status: { in: ["PENDING", "FAILED"] },
      NOT: keepNumbers.map((number) => ({ body: { contains: number } })),
    },
    data: { status: "DEAD", nextAttemptAt: new Date(0), lockedAt: null, lastError: why },
  });
  return result.count;
}

/** Close status messages still waiting that a later status change replaces (finding 73). */
export async function closeReplacedMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.outboundMessage.updateMany({
    where: { id: { in: ids }, status: "PENDING", lockedAt: null },
    data: { status: "DEAD", nextAttemptAt: new Date(0), lastError: "Replaced by a later status change" },
  });
}

/** Close every waiting message of one kind: its sender was switched off. */
export async function closeWaitingOfKind(orgId: string, templateKey: string, reason: string): Promise<void> {
  await prisma.outboundMessage.updateMany({
    where: { orgId, templateKey, status: { in: ["PENDING", "FAILED"] } },
    data: { status: "DEAD", lastError: reason },
  });
}

export async function cancelScheduledMessages(filter: {
  orgId: string;
  jobId: string;
  types: OutboundMessageType[];
  channels: Array<"WHATSAPP" | "EMAIL">;
}): Promise<number> {
  const result = await prisma.outboundMessage.updateMany({
    where: {
      orgId: filter.orgId,
      jobId: filter.jobId,
      channel: { in: filter.channels },
      type: { in: filter.types },
      status: { in: ["PENDING", "FAILED"] },
    },
    data: { status: "DEAD", nextAttemptAt: new Date(0), lockedAt: null },
  });
  return result.count;
}
