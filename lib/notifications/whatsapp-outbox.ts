import { Prisma, type OutboundMessageType } from "@prisma/client";
import React from "react";

import { prisma } from "@/lib/prisma";
import { sendEmail, emailIsConfigured } from "@/lib/notifications/email";
import {
  getWhatsAppConfigForOrg,
  sendCustomWhatsAppMessage,
  sendWhatsAppDocument,
  sendWhatsAppTemplateMessage,
  uploadWhatsAppMedia,
  whatsappHealthCheck,
} from "@/lib/notifications/whatsapp";
import {
  WHATSAPP_PDF_DOCUMENT_KEY,
  deliverWhatsAppPdfDocument,
  deliverEmailPdfDocument,
  isWhatsAppPdfDocumentRow,
  isEmailPdfDocumentRow,
  parseWhatsAppDocumentVars,
  type WhatsAppDocumentVars,
} from "@/lib/notifications/whatsapp-document-outbox";
import { whatsappErrorCode } from "@/lib/notifications/meta-error";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { RepairRequestAlertEmail } from "@/emails/RepairRequestAlertEmail";
import { isMissingTableError } from "@/lib/db-errors";

const MAX_ATTEMPTS = 8;
const LOCK_TTL_MS = 2 * 60 * 1000;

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

function supportsOutbox() {
  return Boolean(Prisma.dmmf.datamodel.models.find((m) => m.name === "OutboundMessage"));
}

export async function enqueueWhatsAppMessage(input: {
  orgId: string;
  to: string;
  body: string;
  type: OutboundMessageType;
  repairRequestId?: string;
  jobId?: string;
  /** Set by payment reminders so a chase can be traced to what it chases. */
  invoiceId?: string;
  /** Statements cover a client, not an invoice; this is their dedupe anchor. */
  clientId?: string;
  /** Which rung of the reminder ladder; the dedupe key with invoiceId. */
  reminderStage?: string;
  provider?: string;
  nextAttemptAt?: Date;
  templateKey?: string;
  templateVars?: string;
  metaTemplateName?: string | null;
  metaTemplateLanguage?: string | null;
  metaTemplateVars?: string | null;
}) {
  if (!supportsOutbox()) {
    // Old Prisma client in this runtime: fall back to best-effort direct send.
    // If this was meant to be scheduled for the future, skip instead of sending early.
    if (input.nextAttemptAt && input.nextAttemptAt.getTime() > Date.now()) {
      return { queued: false, sent: false, deferred: true, error: "Outbox not supported for scheduled messages" };
    }

    const cfg = await getWhatsAppConfigForOrg(input.orgId);
    // No config for this org means not set up, never "use another account":
    // the send functions fall back to the env account when given none.
    if (!cfg) return { queued: false, sent: false, error: "WhatsApp not configured" };
    const direct = await sendCustomWhatsAppMessage(input.to, input.body, cfg);
    return {
      queued: false,
      sent: direct.success,
      messageId: direct.messageId,
      error: direct.error,
      errorCode: direct.errorCode,
    };
  }

  const row = await prisma.outboundMessage
    .create({
      data: {
        channel: "WHATSAPP",
        status: "PENDING",
        type: input.type,
        to: input.to,
        subject: null,
        body: input.body,
        templateKey: input.templateKey,
        templateVars: input.templateVars,
        metaTemplateName: input.metaTemplateName ?? null,
        metaTemplateLanguage: input.metaTemplateLanguage ?? null,
        metaTemplateVars: input.metaTemplateVars ?? null,
        provider: input.provider,
        repairRequestId: input.repairRequestId,
        jobId: input.jobId,
        invoiceId: input.invoiceId,
        clientId: input.clientId,
        reminderStage: input.reminderStage,
        orgId: input.orgId,
        nextAttemptAt: input.nextAttemptAt ?? new Date(),
      },
      select: { id: true },
    })
    .catch(async (error) => {
      // If the outbox table hasn't been deployed yet, fall back to best-effort send.
      const message = error instanceof Error ? error.message : String(error);
      if (isMissingTableError(error) || message.toLowerCase().includes("outboundmessage")) {
        const cfg = await getWhatsAppConfigForOrg(input.orgId);
        if (!cfg) return { id: "", direct: { success: false, error: "WhatsApp not configured" } } as const;
        const direct = input.metaTemplateName
          ? await sendWhatsAppTemplateMessage(
              input.to,
              input.metaTemplateName,
              input.metaTemplateLanguage ?? "en",
              safeJsonArray(input.metaTemplateVars),
              cfg ?? undefined,
            )
          : await sendCustomWhatsAppMessage(input.to, input.body, cfg ?? undefined);
        return { id: "", direct } as const;
      }
      throw error;
    });

  if (!row.id) {
    const direct = (row as { direct?: { success: boolean; messageId?: string; error?: string; errorCode?: string } }).direct;
    return {
      queued: false,
      sent: Boolean(direct?.success),
      messageId: direct?.messageId,
      error: direct?.error,
      errorCode: direct?.errorCode,
    };
  }

  return { queued: true, outboxId: row.id };
}

export async function enqueueEmailMessage(input: {
  orgId: string;
  to: string | string[];
  subject: string;
  body: string;
  type: OutboundMessageType;
  repairRequestId?: string;
  jobId?: string;
  invoiceId?: string;
  clientId?: string;
  reminderStage?: string;
  nextAttemptAt?: Date;
  templateKey?: string;
  templateVars?: string;
}) {
  if (!supportsOutbox()) {
    if (input.nextAttemptAt && input.nextAttemptAt.getTime() > Date.now()) {
      return { queued: false, sent: false, deferred: true, error: "Outbox not supported for scheduled messages" };
    }
    const direct = await sendEmail({ to: input.to, subject: input.subject, text: input.body });
    return {
      queued: false,
      sent: direct.success,
      messageId: direct.success ? direct.messageId : undefined,
      error: direct.success ? undefined : direct.error,
    };
  }

  const toValue = Array.isArray(input.to) ? input.to.join(",") : input.to;
  const row = await prisma.outboundMessage.create({
    data: {
      channel: "EMAIL",
      status: "PENDING",
      type: input.type,
      to: toValue,
      subject: input.subject,
      body: input.body,
      templateKey: input.templateKey,
      templateVars: input.templateVars,
      nextAttemptAt: input.nextAttemptAt ?? new Date(),
      repairRequestId: input.repairRequestId,
      jobId: input.jobId,
      invoiceId: input.invoiceId,
      clientId: input.clientId,
      reminderStage: input.reminderStage,
      orgId: input.orgId,
      provider: "resend",
    },
    select: { id: true },
  });

  return { queued: true, outboxId: row.id };
}

type WhatsAppEnqueueInput = Parameters<typeof enqueueWhatsAppMessage>[0];
type EmailEnqueueInput = Parameters<typeof enqueueEmailMessage>[0];

type SendOptions = {
  /** Deliver at this time instead of now (nudges, scheduled reminders). */
  sendAt?: Date;
  /**
   * What a failed immediate delivery leaves behind. "retry" (the default)
   * keeps the row FAILED for the retry sweep; "dead" closes it, for senders
   * that retry by themselves and must not have the sweep send it as well.
   */
  onFailure?: "retry" | "dead";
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
  | ({ channel: "WHATSAPP" } & Omit<WhatsAppEnqueueInput, "nextAttemptAt"> & SendOptions)
  | ({ channel: "EMAIL" } & Omit<EmailEnqueueInput, "nextAttemptAt"> & SendOptions);

/**
 * SENT: the provider accepted it. QUEUED: the row is waiting (scheduled, or
 * another worker holds it). FAILED: not sent; `error` says why, and the row
 * keeps the error for the outbox page.
 */
export type SendMessageResult = {
  outboxId: string | null;
  status: "SENT" | "QUEUED" | "FAILED";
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
  if (input.attachment) return sendWithAttachment(input);

  const { channel, sendAt, onFailure = "retry", ...fields } = input;
  const queued =
    channel === "EMAIL"
      ? await enqueueEmailMessage({ ...(fields as Omit<EmailEnqueueInput, "nextAttemptAt">), nextAttemptAt: sendAt })
      : await enqueueWhatsAppMessage({ ...(fields as Omit<WhatsAppEnqueueInput, "nextAttemptAt">), nextAttemptAt: sendAt });

  if (!("outboxId" in queued) || !queued.outboxId) {
    // No row was written; the enqueue already tried a direct send (or
    // declined to send a scheduled message early).
    if ("deferred" in queued && queued.deferred) return { outboxId: null, status: "QUEUED", error: queued.error };
    return queued.sent
      ? { outboxId: null, status: "SENT" }
      : { outboxId: null, status: "FAILED", error: queued.error ?? "Send failed" };
  }

  return deliverWrittenRow(queued.outboxId, sendAt, onFailure);
}

async function sendWithAttachment(input: SendMessageInput): Promise<SendMessageResult> {
  const attachment = input.attachment!;
  const isEmail = input.channel === "EMAIL";
  const to = Array.isArray(input.to) ? input.to.join(",") : input.to;
  const subject = input.channel === "EMAIL" ? input.subject : null;
  const rebuild = "rebuildFromJob" in attachment ? attachment.rebuildFromJob : null;

  if (rebuild && !input.jobId) throw new Error("A job document needs the jobId it is rebuilt from");
  if (!rebuild && input.sendAt) throw new Error("An in-memory file is sent now; it cannot be scheduled");

  const row = await prisma.outboundMessage.create({
    data: {
      channel: input.channel,
      status: "PENDING",
      type: input.type,
      to,
      subject,
      body: input.body,
      templateKey: WHATSAPP_PDF_DOCUMENT_KEY,
      // A job document carries its build instructions so the retry sweep can
      // rebuild it; an in-memory file has none, and the sweep closes such rows.
      templateVars: rebuild ? JSON.stringify(rebuild) : null,
      provider: isEmail ? "resend" : "meta",
      jobId: input.jobId,
      invoiceId: input.invoiceId,
      clientId: input.clientId,
      reminderStage: input.reminderStage,
      orgId: input.orgId,
      nextAttemptAt: input.sendAt ?? new Date(),
      // Held while the file is sent below, so the sweep cannot take the row.
      lockedAt: rebuild ? null : new Date(),
    },
    select: { id: true },
  });

  if (rebuild) {
    const { attachment: _attachment, ...rest } = input;
    void _attachment;
    // The row is written; delivery is the ordinary path, which rebuilds the PDF.
    return deliverWrittenRow(row.id, rest.sendAt, rest.onFailure ?? "retry");
  }

  const file = (attachment as { file: { filename: string; content: Buffer } }).file;
  const filename = safePdfFilename(file.filename);
  let sent: { success: boolean; messageId?: string; error?: string; errorCode?: string };
  if (isEmail) {
    const email = await sendEmail({
      to,
      subject: subject ?? "",
      text: input.body,
      attachments: [{ filename, content: file.content }],
    });
    sent = email.success ? { success: true, messageId: email.messageId } : { success: false, error: email.error };
  } else {
    const cfg = await getWhatsAppConfigForOrg(input.orgId);
    if (!cfg) {
      sent = { success: false, error: "WhatsApp not configured", errorCode: "NOT_CONFIGURED" };
    } else {
      const upload = await uploadWhatsAppMedia(file.content, filename, "application/pdf", cfg);
      sent = upload.ok
        ? await sendWhatsAppDocument(to, upload.mediaId, filename, input.body, cfg)
        : { success: false, error: upload.error };
    }
  }

  await prisma.outboundMessage
    .update({
      where: { id: row.id },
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
    ? { outboxId: row.id, status: "SENT" }
    : { outboxId: row.id, status: "FAILED", error: sent.error ?? "Send failed" };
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
  if (!supportsOutbox()) return { ok: false, error: "Outbox not supported in this runtime" };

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

  // Config check first (avoid spinning retries when not configured)
  const whatsappCfg = row.channel === "WHATSAPP" ? await getWhatsAppConfigForOrg(row.orgId ?? undefined) : null;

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

  if (row.channel === "EMAIL" && !emailIsConfigured()) {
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
            ? await sendWhatsAppTemplateMessage(
                row.to,
                row.metaTemplateName,
                row.metaTemplateLanguage ?? "en",
                safeJsonArray(row.metaTemplateVars),
                whatsappCfg ?? undefined,
              )
            : await sendCustomWhatsAppMessage(row.to, row.body, whatsappCfg ?? undefined)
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
          ? result.error?.startsWith("WhatsApp API error")
            ? `API_ERROR_${metaCode ?? "UNKNOWN"}`
            : "SEND_ERROR"
          : "EMAIL_ERROR",
      lastError: result.error?.slice(0, 500) ?? "Unknown error",
      lockedAt: null,
    },
  });
  return { ok: false, error: result.error ?? "Send failed" } satisfies DeliveryResult;
}

export async function deliverOutboundMessageForOrg(id: string, orgId: string) {
  if (!supportsOutbox()) return { ok: false, error: "Outbox not supported in this runtime" };
  const row = await prisma.outboundMessage.findUnique({ where: { id }, select: { id: true, orgId: true } });
  if (!row || row.orgId !== orgId) return { ok: false, error: "Not found" };
  return deliverOutboundMessage(id);
}

async function deliverEmail(row: {
  id: string;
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
    process.env.RESEND_ALERTS_FROM ||
    "Duuka ProMax Alerts <alerts@app.eagleinfosolutions.com>";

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
      const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || process.env.APP_URL?.replace(/\/$/, "");
      const intakeUrl = appUrl ? `${appUrl}/intake/${row.repairRequestId}` : null;

      const subject = `New Repair Request ${request.requestNumber}`;
      const text = [
        `New repair request: ${request.requestNumber}`,
        `Created: ${request.createdAt.toISOString()}`,
        `Name: ${request.customerName}`,
        `Phone: ${request.phone}`,
        `Email: ${request.email ?? ""}`,
        `Device: ${request.deviceType}`,
        `Brand/Model: ${request.brand} ${request.model ?? ""}`,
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

      return sendEmail({ to, subject, text, react, from });
    }
  }

  // New format stores subject separately; legacy stores "Subject\n\nBody" inside body.
  if (row.subject) {
    return sendEmail({ to, subject: row.subject, text: row.body, from });
  }

  const legacySubject = row.body.split("\n")[0] ?? "MRMS Notification";
  return sendEmail({ to, subject: legacySubject, text: row.body, from });
}

export async function retryDueWhatsApp(limit = 25) {
  if (!supportsOutbox()) {
    return { ok: false, error: "Outbox not supported in this runtime" };
  }

  const lockCutoff = new Date(Date.now() - LOCK_TTL_MS);
  const due = await prisma.outboundMessage.findMany({
    where: {
      channel: "WHATSAPP",
      status: { in: ["PENDING", "FAILED"] },
      nextAttemptAt: { lte: new Date() },
      OR: [{ lockedAt: null }, { lockedAt: { lt: lockCutoff } }],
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

  const health = await whatsappHealthCheck().catch((e) => ({ ok: false, error: String(e) }));
  return { ok: true, processed: due.length, sent, failed, health };
}

export async function retryDueOutboundMessages(limit = 25, opts?: { orgId?: string }) {
  if (!supportsOutbox()) {
    return { ok: false, error: "Outbox not supported in this runtime" };
  }

  const lockCutoff = new Date(Date.now() - LOCK_TTL_MS);
  const due = await prisma.outboundMessage.findMany({
    where: {
      ...(opts?.orgId ? { orgId: opts.orgId } : {}),
      status: { in: ["PENDING", "FAILED"] },
      nextAttemptAt: { lte: new Date() },
      OR: [{ lockedAt: null }, { lockedAt: { lt: lockCutoff } }],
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
