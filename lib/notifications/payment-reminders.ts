import { OutboundMessageType } from "@prisma/client";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { REMINDABLE_INVOICE_STATUSES } from "@/lib/commercial/invoice-reminders";
import { normalizePhoneForStorage } from "@/lib/phone";
import { getWhatsAppConfigForOrg } from "@/lib/notifications/whatsapp";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { getClientStatement } from "@/lib/commercial/statements";
import { shareStatementDocument } from "@/lib/notifications/share-document";
import { renderCommunicationTemplate } from "@/lib/notifications/templates";
import { businessNameFor } from "@/lib/notifications/client-words";
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import {
  REMINDER_LADDER,
  effectiveDueDate,
  reminderAnchor,
  stageDueNow,
  startOfDay,
  withinQuietHours,
  type ReminderStage,
} from "@/lib/notifications/payment-reminder-schedule";
import { prisma } from "@/lib/prisma";

/**
 * Automatic payment reminders for invoices sold on terms.
 *
 * Shaped by what the receivables book actually looks like rather than by what a
 * reminder feature usually does. On care at the time of writing: 19 unpaid
 * invoices, 6.3m outstanding, of which 5.1m is still inside terms and 2.8m
 * sits on a single client holding ten separate invoices. So:
 *
 *   - This is preventive, not recovery. Eighty-two per cent of the book is
 *     still inside its terms, which is exactly what a ladder can protect. It
 *     will not collect an old debt, and pretending otherwise would be the
 *     wrong promise to build against.
 *   - A client holding several unpaid invoices gets one statement, not one
 *     message per invoice. C-Care IHK holds ten — nearly half the book by
 *     value. Ten messages in a morning is how a reminder system turns into a
 *     reason to block the number.
 *   - A large balance is never chased by template. Above `manualReviewAbove`
 *     the ladder stops and a person is asked to call, because a substantial
 *     debt answered by an automated message reads as an insult and does not
 *     work. No current invoice reaches the default ceiling, so this guard is
 *     deliberate policy rather than something the present book exercises.
 *
 * The ladder is deliberately silent for the first three weeks of a 30-day
 * term. Chasing on day three signals distrust of a customer who is not late,
 * and teaches everyone to ignore the channel before it is needed.
 */

function reminderBody(params: {
  tone: ReminderStage["tone"];
  clientName: string;
  invoiceNumber: string;
  amount: string;
  dueLabel: string;
  companyName: string;
  anchorSource: "delivery-note" | "job-handover" | "issued";
  anchorLabel: string;
}) {
  const { tone, clientName, invoiceNumber, amount, dueLabel, companyName } = params;
  // Naming what the money was for outperforms naming the document: it recalls
  // the value received rather than the obligation, and the customer often
  // walks back through the door, so the wording has to survive meeting them.
  const received =
    params.anchorSource === "issued"
      ? ""
      : ` for the work collected on ${params.anchorLabel}`;

  if (tone === "courtesy") {
    return `Hi ${clientName},\n\nA friendly note that invoice ${invoiceNumber}${received} — ${amount} — falls due on ${dueLabel}.\n\nIf it is already on its way, thank you and please ignore this.\n\n${companyName}`;
  }
  if (tone === "due") {
    return `Hi ${clientName},\n\nInvoice ${invoiceNumber}${received} — ${amount} — is due today, ${dueLabel}.\n\nIf you would like the invoice sent again or need another payment method, just reply to this message.\n\n${companyName}`;
  }
  if (tone === "firm") {
    return `Hi ${clientName},\n\nInvoice ${invoiceNumber}${received} was due on ${dueLabel} and ${amount} is still outstanding.\n\nCould you let us know when payment will be made? If something is wrong with the invoice, tell us and we will put it right.\n\n${companyName}`;
  }
  return `Hi ${clientName},\n\nInvoice ${invoiceNumber} — ${amount} — remains unpaid since ${dueLabel}.\n\nThis is our last automatic reminder; one of our team will follow up personally. If payment has been made, please send us the reference so we can clear it.\n\n${companyName}`;
}

export { REMINDER_LADDER, effectiveDueDate, reminderAnchor, stageDueNow, withinQuietHours };
export type { ReminderStage };

export type ReminderOutcome = {
  invoiceId: string;
  invoiceNumber: string;
  stage: string;
  // "queued", not "sent": the engine hands the message to the outbox and asks
  // for delivery, but whether the provider accepted it is the outbox row's
  // business. Reporting "sent" here made a run that failed at the provider read
  // as a clean one in the cron summary.
  action: "queued" | "dry-run" | "skipped" | "manual-review" | "statement";
  reason?: string;
};

export async function runPaymentReminders(params: {
  orgId: string;
  now?: Date;
  /** Overrides the stored setting; the cron passes nothing. */
  forceDryRun?: boolean;
}): Promise<ReminderOutcome[]> {
  const now = params.now ?? new Date();
  const settings = await prisma.paymentReminderSettings.findUnique({ where: { orgId: params.orgId } });
  if (!settings?.enabled) return [];
  const dryRun = params.forceDryRun ?? settings.dryRun;

  if (!withinQuietHours(now, settings.quietHourStart, settings.quietHourEnd)) return [];

  const org = await prisma.organization.findUnique({
    where: { id: params.orgId },
    select: { name: true, baseCurrency: true },
  });
  if (!org) return [];
  // The name from Branding, as every other client message is signed (AJ3b).
  const companyName = await businessNameFor(params.orgId);

  // The org's own WhatsApp line, canonicalised once, so no reminder can be
  // addressed to the business itself. Null when WhatsApp is not configured,
  // which simply means the check cannot fire.
  const ownConfig = await getWhatsAppConfigForOrg(params.orgId);
  const ownNumber = ownConfig?.businessNumber?.trim()
    ? normalizePhoneForStorage(ownConfig.businessNumber)
    : null;

  const invoices = await prisma.invoice.findMany({
    // Only an issued invoice owes (lib/finance/reconciliation.ts): a draft has
    // not been sent and a customer is never reminded about one.
    where: { orgId: params.orgId, status: { in: [...REMINDABLE_INVOICE_STATUSES] } },
    select: {
      id: true,
      invoiceNumber: true,
      issuedAt: true,
      dueDate: true,
      totalAmount: true,
      paidAmount: true,
      currency: true,
      exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      clientId: true,
      client: { select: { id: true, fullName: true, organization: true, phone: true, email: true } },
      job: { select: { deliveredAt: true, completedAt: true } },
      deliveryNotes: { select: { deliveredAt: true }, orderBy: { deliveredAt: "asc" }, take: 1 },
    },
  });

  // Owed after credit notes, in each invoice's currency (lib/commercial/amount-owed).
  const owedOn = (i: (typeof invoices)[number]) => documentOwed(i, org.baseCurrency).doc.owed;
  const outstanding = invoices.filter((i) => owedOn(i) > 0.5);
  const perClient = new Map<string, number>();
  for (const i of outstanding) {
    if (i.clientId) perClient.set(i.clientId, (perClient.get(i.clientId) ?? 0) + 1);
  }

  const results: ReminderOutcome[] = [];
  /** clientId -> the invoice number that first triggered a statement this run. */
  const statementClients = new Map<string, string>();

  for (const invoice of outstanding) {
    try {
      const balance = owedOn(invoice);
      const currency = normalizeCurrency(invoice.currency, org.baseCurrency);
      const due = effectiveDueDate(invoice, settings.paymentTermsDays);
      // What this invoice has actually been *delivered*, so the ladder can tell a
      // cold start from a customer who has been climbing it.
      //
      // SENT only, deliberately. A message that failed at the provider — a dead
      // number, a block — was never heard, and counting it would walk someone up
      // the ladder on the strength of messages that never arrived, until the
      // final rung fired at a person who had received nothing. The dedupe below
      // still counts the attempt, so nothing is re-queued; the two guards ask
      // different questions and want different answers.
      const sentStages = (
        await prisma.outboundMessage.findMany({
          where: {
            orgId: params.orgId,
            invoiceId: invoice.id,
            type: OutboundMessageType.INVOICE_REMINDER,
            status: "SENT",
            reminderStage: { not: null },
          },
          select: { reminderStage: true },
        })
      ).map((m) => m.reminderStage!);
      const stage = stageDueNow(due, now, sentStages);
      const push = (action: ReminderOutcome["action"], reason?: string) =>
        results.push({ invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, stage: stage?.key ?? "-", action, reason });

      if (!stage) continue;

      // The ceiling is set in the business's own currency, so a foreign
      // invoice is compared on its base value (finding 67).
      if (documentOwed(invoice, org.baseCurrency).base.owed > settings.manualReviewAbove) {
        push("manual-review", `balance ${formatMoney(balance, currency)} is above the automatic ceiling`);
        continue;
      }
      if (settings.statementForMultiInvoice && invoice.clientId && (perClient.get(invoice.clientId) ?? 0) > 1) {
        // Deferred, not dropped: the client is collected here and sent one
        // statement after the loop, so ten invoices produce one message rather
        // than ten. Recording the invoice that triggered it keeps the reason
        // visible in the run summary.
        statementClients.set(invoice.clientId, invoice.invoiceNumber);
        push("statement", "client holds several unpaid invoices — one statement sent instead");
        continue;
      }
      if (!invoice.client) {
        push("skipped", "no client on the invoice");
        continue;
      }

      // Already attempted at this rung — attempted, not delivered. A failed
      // message is the retry sweep's to re-send, and queuing a second row for the
      // same rung would mean two copies could both eventually land. This is why
      // it asks a different question from the delivery history above.
      //
      // PREVIEW rows are excluded deliberately. A dry run is a rehearsal, and
      // counting it as the message would mean a fortnight of watching the outbox
      // silently consumed every reminder the customer was owed: the switch to
      // live would then send nothing at all, and look like it was working.
      const already = await prisma.outboundMessage.findFirst({
        where: {
          orgId: params.orgId,
          invoiceId: invoice.id,
          reminderStage: stage.key,
          status: { not: "PREVIEW" },
        },
        select: { id: true },
      });
      if (already) continue;

      // One message per invoice per day, whatever the ladder thinks. Two rungs
      // can fall close together and the customer does not care why.
      const sentToday = await prisma.outboundMessage.findFirst({
        where: {
          orgId: params.orgId,
          invoiceId: invoice.id,
          type: OutboundMessageType.INVOICE_REMINDER,
          status: { not: "PREVIEW" },
          createdAt: { gte: startOfDay(now) },
        },
        select: { id: true },
      });
      if (sentToday) {
        push("skipped", "already messaged today");
        continue;
      }

      const anchor = reminderAnchor(invoice);
      const body = reminderBody({
        tone: stage.tone,
        clientName: invoice.client.fullName,
        invoiceNumber: invoice.invoiceNumber,
        amount: formatMoney(balance, currency),
        dueLabel: formatEATDocDate(due),
        companyName,
        anchorSource: anchor.source,
        anchorLabel: formatEATDocDate(anchor.at),
      });

      // One channel, not both. Two copies of the same chase reads as a machine
      // losing track of itself.
      const stopped = await askedToStop(params.orgId, invoice.client.phone);
      const channel = invoice.client.phone && !stopped ? "whatsapp" : invoice.client.email ? "email" : null;
      if (!channel) {
        push("skipped", stopped ? "client replied STOP on WhatsApp and has no email" : "client has neither phone nor email");
        continue;
      }

      // Never chase the business on its own line. A client record holding the
      // org's own WhatsApp number turns every reminder into the shop dunning
      // itself, and the ladder would keep climbing because nobody replies to
      // themselves. care has such a record today — the owner's own customer row
      // carries the configured business number — and it is only harmless because
      // that customer has no invoices. This is the cheap guard, not a diagnosis:
      // nothing has been misdirected yet. Compared canonically, since the config
      // and a client record are almost never written the same way.
      if (channel === "whatsapp" && ownNumber && normalizePhoneForStorage(invoice.client.phone!) === ownNumber) {
        push("skipped", "client phone is the organisation's own WhatsApp number — correct the client record");
        continue;
      }

      // WhatsApp will not deliver a free-form business message outside the
      // 24-hour window the customer opens by writing first, and a customer who
      // owes money is quiet by definition — so that window is nearly always shut.
      // Meta accepts the send regardless and returns a message id, which is why
      // the first live run reported five sent and one arrived. An approved
      // template is the only thing that reaches a closed window.
      //
      // Two templates, chosen by which side of the due date we are on, because a
      // template cannot branch and "falls due on" is wrong for July.
      const rendered = await renderCommunicationTemplate({
        orgId: params.orgId,
        // The due day itself takes the upcoming one: "falls due on" today is
        // true, "was due on" today is not (design review AH2g).
        key: stage.offsetDays <= 0 ? "PAYMENT_REMINDER_UPCOMING" : "PAYMENT_REMINDER_OVERDUE",
        channel: channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
        variables: {
          customerName: invoice.client.fullName,
          companyName,
          invoiceNumber: invoice.invoiceNumber,
          amount: formatMoney(balance, currency),
          dueLabel: formatEATDocDate(due),
          dueDate: formatEATDocDate(due),
        },
        // No template configured: fall back to the hand-written body rather than
        // sending nothing. Inside an open window it still arrives, and the outbox
        // records which path was taken.
        fallback: { body, subject: `Invoice ${invoice.invoiceNumber} — ${formatMoney(balance, currency)}` },
      });

      const common = {
        orgId: params.orgId,
        invoiceId: invoice.id,
        reminderStage: stage.key,
        type: OutboundMessageType.INVOICE_REMINDER,
        metaTemplateName: rendered.metaTemplateName,
        metaTemplateLanguage: rendered.metaLanguageCode,
        metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
      };
      // A dry run writes the message it would have sent, as PREVIEW. Recording
      // nothing would have made the preview unreadable — the settings page
      // promises the outbox can be read for a fortnight before the feature is
      // allowed to speak, and a summary in a cron response is not that.
      if (dryRun) {
        const preview = { orgId: params.orgId, invoiceId: invoice.id, reminderStage: stage.key, type: OutboundMessageType.INVOICE_REMINDER, body, preview: true };
        await sendMessage(
          channel === "whatsapp"
            ? { channel: "WHATSAPP", ...preview, to: invoice.client.phone! }
            : { channel: "EMAIL", ...preview, to: invoice.client.email!, subject: `Invoice ${invoice.invoiceNumber} — ${formatMoney(balance, currency)}` },
        );
        push("dry-run");
        continue;
      }

      // Written and delivered now: a reminder saying "due today" must not wait
      // for the daily retry sweep. A delivery failure is returned, not thrown,
      // so one bad send does not abandon the invoices after it; the row keeps
      // the error and the sweep retries it.
      if (channel === "whatsapp") {
        await sendMessage({ channel: "WHATSAPP", ...common, to: invoice.client.phone!, body: rendered.body || body });
      } else {
        await sendMessage({
          channel: "EMAIL",
          ...common,
          to: invoice.client.email!,
          subject: rendered.subject ?? `Invoice ${invoice.invoiceNumber} — ${formatMoney(balance, currency)}`,
          body: rendered.body || body,
        });
      }
      push("queued");
    } catch (error) {
      // One bad invoice (bad data, dead template render, failed enqueue)
      // must not abandon every invoice after it in the run.
      results.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        stage: "-",
        action: "skipped",
        reason: error instanceof Error ? error.message.slice(0, 160) : "unexpected error",
      });
    }
  }

  // ── statements ────────────────────────────────────────────────────────────
  // Monthly, not per rung. A statement is a periodic summary of an account
  // rather than a chase of one document, and a client with ten overdue
  // invoices would otherwise receive one every time any of them moved.
  const period = `STMT-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  for (const [clientId, triggeredBy] of statementClients) {
    const already = await prisma.outboundMessage.findFirst({
      // A statement that could not go is tried again the next day.
      where: { orgId: params.orgId, clientId, reminderStage: period, status: { notIn: ["PREVIEW", "DEAD"] } },
      select: { id: true },
    });
    if (already) continue;

    const client = await prisma.client.findFirst({
      where: { id: clientId, orgId: params.orgId },
      select: { fullName: true, phone: true, email: true },
    });
    const stopped = await askedToStop(params.orgId, client?.phone);
    const channel = client?.phone && !stopped ? "whatsapp" : client?.email ? "email" : null;
    if (!client || !channel) {
      results.push({ invoiceId: clientId, invoiceNumber: triggeredBy, stage: period, action: "skipped", reason: stopped ? "client replied STOP on WhatsApp and has no email" : "client has neither phone nor email" });
      continue;
    }

    if (dryRun) {
      const statement = await getClientStatement(params.orgId, clientId, org.baseCurrency);
      const preview = {
        orgId: params.orgId,
        clientId,
        reminderStage: period,
        type: OutboundMessageType.INVOICE_REMINDER,
        body: `Statement of account for ${client.fullName}: ${statement.lines.length} document(s), ${formatMoney(statement.totals.outstanding, statement.currency)} outstanding.`,
        preview: true,
      };
      await sendMessage(
        channel === "whatsapp"
          ? { channel: "WHATSAPP", ...preview, to: client.phone! }
          : { channel: "EMAIL", ...preview, to: client.email!, subject: `Statement of account — ${formatMoney(statement.totals.outstanding, statement.currency)}` },
      );
      results.push({ invoiceId: clientId, invoiceNumber: triggeredBy, stage: period, action: "dry-run" });
      continue;
    }

    const ok = await shareStatementDocument({
      orgId: params.orgId,
      clientId,
      channel,
      baseCurrency: org.baseCurrency,
      reminderStage: period,
    });
    results.push({
      invoiceId: clientId,
      invoiceNumber: triggeredBy,
      stage: period,
      action: ok ? "queued" : "skipped",
      reason: ok ? undefined : "statement could not be sent",
    });
  }

  return results;
}
