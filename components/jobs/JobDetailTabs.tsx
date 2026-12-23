"use client";

import { canFollow } from "@/lib/nav/page-guards";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import type { Role } from "@prisma/client";
import Link from "next/link";
import { formatMoney } from "@/lib/currency";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { markMessagesReadAction, sendManualReplyAction, sendQuotationViaWhatsAppAction, sendInvoiceViaWhatsAppAction, sendJobCardViaWhatsAppAction, sendQuotationViaEmailAction, sendInvoiceViaEmailAction, sendJobCardViaEmailAction, updateJobAction, updateOneTimeExternalAssignmentAction, recordClientPaymentAction, recordTechnicianPayoutAction, generateJobDeliveryNoteAction, clearCancelledBillAction } from "@/app/(app)/jobs/[id]/actions";
import { CheckboxField, LineItemTotals } from "@/components/forms";
import { DataTable } from "@/components/ui/DataTable";
import { JobCompletionFlowModal } from "@/components/jobs/JobCompletionFlowModal";
import { JobDocumentTimeline } from "@/components/jobs/JobDocumentTimeline";
import { JobStatusBadge } from "@/components/jobs/JobStatusBadge";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RowActionsMenu, closeRowMenus } from "@/components/shared/RowActionsMenu";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { AuditTimeline } from "@/components/shared/AuditTimeline";
import { PhotoUploader } from "@/components/shared/PhotoUploader";
import type { PhotosAllowed } from "@/lib/jobs/photo-access";
import { resolveTechCost } from "@/lib/billing";
import { formatEATDateTime, formatEATMediumDate, formatElapsedHours, eatDateKey } from "@/lib/date-eat";
import { canGenerateInvoiceForStatus, canGenerateQuotationForStatus } from "@/lib/documents";
import { JobStatus, normalizeJobStatus, jobStageIndex, primaryNextStatus } from "@/lib/job-status";
import type { TradeStage, TradeWords } from "@/lib/trades/templates";
import { currentStage, mayCancel, nextStages, primaryNextStage } from "@/lib/trades/stage-moves";
import { needsPriceFirst, nextJobStatuses } from "@/lib/jobs/lifecycle";
import { shouldOpenJobCompletionFlow } from "@/lib/jobs/completion-flow";
import type { JobDocumentTimelineEntry } from "@/lib/jobs/job-document-timeline-shared";
import { can } from "@/lib/permissions";
import { clientDisplayName } from "@/lib/client-name";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { jobAttentionItems } from "@/lib/jobs/attention";
import { openWorkSections } from "@/lib/jobs/work-sections";
import { FoldSection } from "@/components/shared/FoldSection";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
type Segment = "work" | "money" | "photos" | "messages" | "history" | "assessment";

/** Slides the row along to the chosen tab, where a small phone cuts it off. */
const showTab = (tab: HTMLButtonElement | null) => {
  const row = tab?.parentElement;
  if (!tab || !row) return;
  const over = tab.getBoundingClientRect().right - row.getBoundingClientRect().right;
  if (over > 0) row.scrollLeft += over + 16;
};

const tabs = ["overview", "client", "diagnosis", "repair", "financials", "documents", "timeline", "photos", "messages"] as const;

function formatUtcDateTime(value: Date | string) {
  return formatEATDateTime(value);
}

// Sentence case: "Ready for pickup", as the badges elsewhere say it.
function prettyEnum(value: string) {
  const words = value.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Job status → RecordActionBar pill tone (mirrors JobStatusBadge colors).
const JOB_BAR_TONE: Record<ReturnType<typeof normalizeJobStatus>, BadgeTone> = {
  RECEIVED: "neutral",
  DIAGNOSING: "info",
  REFERRED: "violet",
  AWAITING_APPROVAL: "warning",
  IN_REPAIR: "success",
  READY_FOR_PICKUP: "accent",
  COMPLETED: "success",
  CLOSED: "neutral",
};

function communicationLabel(value: Props["job"]["communicationStatus"]) {
  if (!value || value === "NONE") return "No update yet";
  if (value === "AWAITING_RESPONSE") return "Awaiting client response";
  if (value === "APPROVED") return "Client approved";
  if (value === "DECLINED") return "Client declined";
  return prettyEnum(value);
}

function recommendationLabel(value: Props["job"]["recommendationOption"], staged = false) {
  if (!value) return "Not set";
  if (value === "PROCEED_REPAIR") return staged ? "Go ahead with the work" : "Proceed with repair";
  if (value === "REPLACE_DEVICE") return "Replace device";
  if (value === "RETURN_UNREPAIRED") return staged ? "Do not go ahead" : "Return unrepaired";
  return prettyEnum(value);
}

function hoursSince(value: Date | string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60)));
}

function previewText(value: string | null | undefined, max = 240) {
  if (!value) return "-";
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max).trimEnd()}…`;
}

function statusWatchLabel(status: JobStatus, ageHours: number) {
  if (status === "AWAITING_APPROVAL" && ageHours >= 24) return "Client response delayed";
  if (status === "DIAGNOSING" && ageHours >= 12) return "Diagnosis aging";
  if (status === "RECEIVED" && ageHours >= 8) return "Needs triage";
  if (status === "IN_REPAIR" && ageHours >= 48) return "Repair duration high";
  if (status === "READY_FOR_PICKUP" && ageHours >= 24) return "Pickup follow-up due";
  return null;
}

const panelShellClass =
  "dc-card overflow-hidden p-5";
const softSectionClass =
  "space-y-3 rounded-xl bg-[var(--panel-strong)] p-3";
const fieldClass =
  "w-full rounded-lg bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14";
const areaClass =
  "min-h-24 w-full rounded-lg bg-[var(--panel-strong)] px-3 py-1.5 text-sm outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14";

type InboundMsg = {
  id: string;
  from: string;
  body: string | null;
  mediaType: string | null;
  mediaCaption: string | null;
  timestamp: Date;
  isRead: boolean;
};

type OutboundMsg = {
  id: string;
  to: string;
  body: string;
  type: string;
  status: string;
  sentAt: Date | null;
  createdAt: Date;
  providerDeliveryStatus: string | null;
  lastError: string | null;
};

type ThreadEntry =
  | { kind: "inbound"; msg: InboundMsg; sortAt: Date }
  | { kind: "outbound"; msg: OutboundMsg; sortAt: Date };

function formatMsgTime(d: Date) {
  return new Intl.DateTimeFormat("en-UG", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

function DeliveryDot({ status }: { status: string | null }) {
  if (!status) return null;
  const color =
    status === "read" ? "text-blue-500"
    : status === "delivered" ? "text-emerald-500"
    : status === "sent" ? "text-[var(--ink-muted)]"
    : status === "failed" ? "text-red-500"
    : "text-[var(--ink-muted)]";
  return (
    <span className={`text-[0.75rem] font-medium ${color}`} title={status}>
      {status === "read" ? "Read" : status === "delivered" ? "Delivered" : status === "sent" ? "Sent" : status === "failed" ? "Failed" : status}
    </span>
  );
}

const OUTBOX_STATUS_STYLES: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Queued", cls: "text-amber-600 dark:text-amber-400" },
  FAILED: { label: "Failed", cls: "text-red-600 dark:text-red-400" },
  DEAD: { label: "Dead", cls: "text-[var(--ink-muted)]" },
  PREVIEW: { label: "Preview", cls: "text-sky-600 dark:text-sky-400" },
};

/**
 * The outbox status of a generated message. The delivery dot below shows what
 * Meta reports once sent; this shows whether the app ever got it out. Two
 * states look identical without it: a message queued-but-never-sent and one
 * actually delivered are both just bubbles here, and that is how whole runs of
 * status messages silently went nowhere.
 */
function OutboxStatusBadge({ status, lastError }: { status: string | null; lastError?: string | null }) {
  if (!status || status === "SENT") return null;
  const s = OUTBOX_STATUS_STYLES[status] ?? { label: status, cls: "text-[var(--ink-muted)]" };
  return (
    <span className={`font-bold ${s.cls}`} title={status === "PENDING" && lastError ? lastError : undefined}>
      {s.label}
    </span>
  );
}

function MessagesTab({
  jobId,
  clientPhone,
  clientEmail,
  canSendQuote,
  canSendInvoice,
  canSendJobCard,
  inbound,
  outbound,
}: {
  jobId: string;
  clientPhone: string | null | undefined;
  clientEmail: string | null | undefined;
  canSendQuote: boolean;
  canSendInvoice: boolean;
  canSendJobCard: boolean;
  inbound: InboundMsg[];
  outbound: OutboundMsg[];
}) {
  const router = useRouter();
  const [isMarkingRead, startMarkReadTransition] = useTransition();
  const [isSending, startSendTransition] = useTransition();
  const [isSendingQuote, startSendQuoteTransition] = useTransition();
  const [isSendingInvoice, startSendInvoiceTransition] = useTransition();
  const [isSendingJobCard, startSendJobCardTransition] = useTransition();
  const [isEmailingQuote, startEmailQuoteTransition] = useTransition();
  const [isEmailingInvoice, startEmailInvoiceTransition] = useTransition();
  const [isEmailingJobCard, startEmailJobCardTransition] = useTransition();
  const [replyText, setReplyText] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [jobCardError, setJobCardError] = useState<string | null>(null);

  function emailSend(
    action: (id: string) => Promise<{ success: boolean; error?: string }>,
    start: React.TransitionStartFunction,
    setErr: (v: string | null) => void,
    fallback: string,
  ) {
    setErr(null);
    start(async () => {
      const res = await action(jobId);
      if (res.success) router.refresh();
      else setErr(res.error ?? fallback);
    });
  }

  const thread: ThreadEntry[] = [
    ...inbound.map((msg) => ({ kind: "inbound" as const, msg, sortAt: new Date(msg.timestamp) })),
    ...outbound.map((msg) => ({ kind: "outbound" as const, msg, sortAt: new Date(msg.sentAt ?? msg.createdAt) })),
  ].sort((a, b) => a.sortAt.getTime() - b.sortAt.getTime());

  const unread = inbound.filter((m) => !m.isRead);

  function handleMarkRead() {
    startMarkReadTransition(async () => {
      await markMessagesReadAction(jobId);
      router.refresh();
    });
  }

  function handleSend() {
    if (!replyText.trim()) return;
    setSendError(null);
    startSendTransition(async () => {
      const res = await sendManualReplyAction(jobId, replyText);
      if (res.success) {
        setReplyText("");
        router.refresh();
      } else {
        setSendError(res.error ?? "Failed to send");
      }
    });
  }

  function handleSendQuote() {
    setQuoteError(null);
    startSendQuoteTransition(async () => {
      const res = await sendQuotationViaWhatsAppAction(jobId);
      if (res.success) {
        router.refresh();
      } else {
        setQuoteError(res.error ?? "Failed to send quotation");
      }
    });
  }

  function handleSendInvoice() {
    setInvoiceError(null);
    startSendInvoiceTransition(async () => {
      const res = await sendInvoiceViaWhatsAppAction(jobId);
      if (res.success) {
        router.refresh();
      } else {
        setInvoiceError(res.error ?? "Failed to send invoice");
      }
    });
  }

  function handleSendJobCard() {
    setJobCardError(null);
    startSendJobCardTransition(async () => {
      const res = await sendJobCardViaWhatsAppAction(jobId);
      if (res.success) {
        router.refresh();
      } else {
        setJobCardError(res.error ?? "Failed to send job card");
      }
    });
  }

  return (
    <div className="dc-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
        <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">
          Messages
        </p>
        {unread.length > 0 ? (
          <button
            type="button"
            disabled={isMarkingRead}
            onClick={handleMarkRead}
            className="rounded-lg bg-[var(--panel-strong)] px-3 py-1 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)]/50 disabled:opacity-50"
          >
            Mark {unread.length} as read
          </button>
        ) : null}
      </div>


      {thread.length === 0 ? (
        <div className="px-6 py-10 text-center text-sm text-[var(--ink-muted)]">
          No messages yet.
        </div>
      ) : (
        <div className="flex flex-col gap-2 p-4">
          {thread.map((entry) => {
            if (entry.kind === "outbound") {
              const m = entry.msg;
              return (
                <div key={m.id} className="flex flex-col items-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-[var(--accent)] px-3.5 py-2.5 text-sm text-black shadow-sm">
                    <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[0.75rem] text-[var(--ink-muted)]">
                    <span>{formatMsgTime(m.sentAt ?? m.createdAt)}</span>
                    {m.type === "STAFF_REPLY" ? (
                      <span className="text-[var(--ink-muted)]">staff reply</span>
                    ) : (
                      <span className="capitalize text-[var(--ink-muted)]">
                        {m.type.replaceAll("_", " ").toLowerCase()}
                      </span>
                    )}
                    <OutboxStatusBadge status={m.status} lastError={m.lastError} />
                    <DeliveryDot status={m.providerDeliveryStatus} />
                  </div>
                  {m.status !== "SENT" && m.lastError ? (
                    <p
                      className="mt-0.5 max-w-[85%] truncate text-right text-[0.7rem] text-red-600/90 dark:text-red-400/90"
                      title={m.lastError}
                    >
                      {m.lastError}
                    </p>
                  ) : null}
                </div>
              );
            } else {
              const m = entry.msg;
              return (
                <div key={m.id} className="flex flex-col items-start">
                  <div className={`max-w-[80%] rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-sm shadow-sm ${m.isRead ? "bg-[var(--panel-strong)] text-[var(--ink)]" : "bg-[var(--panel-strong)] text-[var(--ink)] ring-2 ring-[var(--accent)]/30"}`}>
                    {m.body ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                    ) : m.mediaType ? (
                      <p className="italic text-[var(--ink-muted)]">
                        [{m.mediaType}]{m.mediaCaption ? `: ${m.mediaCaption}` : ""}
                      </p>
                    ) : (
                      <p className="italic text-[var(--ink-muted)]">[message]</p>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[0.75rem] text-[var(--ink-muted)]">
                    <span>{m.from}</span>
                    <span>{formatMsgTime(m.timestamp)}</span>
                    {!m.isRead ? (
                      <span className="font-semibold text-[var(--accent)]">unread</span>
                    ) : null}
                  </div>
                </div>
              );
            }
          })}
        </div>
      )}

      {clientPhone || clientEmail ? (
        <div className="border-t border-[var(--line)] p-3 space-y-2">
          {(canSendQuote || canSendInvoice || canSendJobCard) ? (
            <div className="flex flex-wrap items-center gap-2">
              {canSendQuote ? (
                <>
                  {clientPhone ? (
                    <button type="button" onClick={handleSendQuote} disabled={isSendingQuote} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isSendingQuote ? "Sending…" : "WhatsApp quote"}
                    </button>
                  ) : null}
                  {clientEmail ? (
                    <button type="button" onClick={() => emailSend(sendQuotationViaEmailAction, startEmailQuoteTransition, setQuoteError, "Failed to email quotation")} disabled={isEmailingQuote} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isEmailingQuote ? "Emailing…" : "Email quote"}
                    </button>
                  ) : null}
                  {quoteError ? <p className="text-xs text-red-600">{quoteError}</p> : null}
                </>
              ) : null}
              {canSendInvoice ? (
                <>
                  {clientPhone ? (
                    <button type="button" onClick={handleSendInvoice} disabled={isSendingInvoice} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isSendingInvoice ? "Sending…" : "WhatsApp invoice"}
                    </button>
                  ) : null}
                  {clientEmail ? (
                    <button type="button" onClick={() => emailSend(sendInvoiceViaEmailAction, startEmailInvoiceTransition, setInvoiceError, "Failed to email invoice")} disabled={isEmailingInvoice} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isEmailingInvoice ? "Emailing…" : "Email invoice"}
                    </button>
                  ) : null}
                  {invoiceError ? <p className="text-xs text-red-600">{invoiceError}</p> : null}
                </>
              ) : null}
              {canSendJobCard ? (
                <>
                  {clientPhone ? (
                    <button type="button" onClick={handleSendJobCard} disabled={isSendingJobCard} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isSendingJobCard ? "Sending…" : "WhatsApp job card"}
                    </button>
                  ) : null}
                  {clientEmail ? (
                    <button type="button" onClick={() => emailSend(sendJobCardViaEmailAction, startEmailJobCardTransition, setJobCardError, "Failed to email job card")} disabled={isEmailingJobCard} className="btn-premium-secondary rounded-xl px-3 py-1.5 text-sm disabled:opacity-50">
                      {isEmailingJobCard ? "Emailing…" : "Email job card"}
                    </button>
                  ) : null}
                  {jobCardError ? <p className="text-xs text-red-600">{jobCardError}</p> : null}
                </>
              ) : null}
            </div>
          ) : null}
          {clientPhone ? (
            <>
              <div className="flex gap-2 items-end">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Type a reply…"
                  rows={2}
                  disabled={isSending}
                  className="min-h-[60px] flex-1 resize-none rounded-xl bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={isSending || !replyText.trim()}
                  className="btn-premium-secondary shrink-0 rounded-xl px-4 py-2 text-sm disabled:opacity-50"
                >
                  {isSending ? "Sending…" : "Send"}
                </button>
              </div>
              {sendError ? <p className="text-xs text-red-600">{sendError}</p> : null}
              <p className="text-[0.75rem] text-[var(--ink-muted)]">Sending to {clientPhone}</p>
            </>
          ) : (
            <p className="text-[0.75rem] text-[var(--ink-muted)]">No phone number on file — documents above can still be emailed; a WhatsApp reply needs a phone.</p>
          )}
        </div>
      ) : (
        <div className="border-t border-[var(--line)] px-4 py-3 text-xs text-[var(--ink-muted)]">
          No client phone or email, so this cannot be sent.
        </div>
      )}
    </div>
  );
}

type Props = {
  role: Role;
  permissions?: string[];
  /** The business's trade stages (lib/trades); null or absent for repair. */
  tradeStages?: readonly TradeStage[] | null;
  /** The trade's words for the item and the worker; absent for repair. */
  tradeWords?: TradeWords | null;
  /** False for a trade whose jobs carry no item to hand over (clearing). */
  tradeHasItem?: boolean;
  /** The answers given at intake, as label and value (lib/trades/intake). */
  intakeRows?: { key: string; label: string; value: string }[];
  /** The payment type picked first: Deposit for a trade that takes one at booking. */
  defaultPaymentKind?: "PAYMENT" | "DEPOSIT";
  /**
   * Whether VAT is offered on this job. A trade business that does not charge
   * VAT (Settings > Branding) gets no VAT box; repair keeps it as it was.
   */
  vatChoice?: boolean;
  orgBaseCurrency: string;
  supportedCurrencies: string[];
  returnTo?: string;
  returnLabel?: string;
  initialTab?: string;
  documentTimeline?: JobDocumentTimelineEntry[];
  technicians: Array<{
    id: string;
    name: string;
    role: Role;
  }>;
  deviceHistory?: Array<{
    id: string;
    jobNumber: string;
    status: JobStatus;
    receivedAt: Date;
    completedAt: Date | null;
    updatedAt: Date;
  }>;
  job: {
    id: string;
    clientId?: string | null;
    jobNumber: string;
    status: JobStatus;
    /** The trade stage the job is in; null for repair. */
    stageKey?: string | null;
    deviceType: string;
    brand: string;
    model: string;
    issueDescription: string;
    serviceType?: "HARDWARE" | "SOFTWARE" | "BOTH" | null;
    softwareOsInstall?: boolean;
    softwareDriversUpdates?: boolean;
    softwareDataBackupRestore?: boolean;
    softwareAccountSetup?: boolean;
    softwarePerformanceTune?: boolean;
    softwareThirdPartyApps?: boolean;
    softwareRequestedNotes?: string | null;
    softwareLicenseAttested?: boolean;
    softwareInstallerSource?:
      | "CLIENT_PROVIDED_INSTALLER"
      | "CLIENT_ACCOUNT_LOGIN"
      | "COMPANY_LICENSE"
      | "OPEN_SOURCE"
      | "OTHER"
      | null;
    softwareInstallerSourceNote?: string | null;
    workflowReason?:
      | "NONE"
      | "PARTS_PENDING"
      | "SPECIALIST_ESCALATION"
      | "CLIENT_DECLINED"
      | "UNREPAIRABLE"
      | "CUSTOMER_CANCELLED"
      | "OTHER"
      | "CLIENT_APPROVED"
      | "CLIENT_APPROVED_PARTS_PENDING"
      | "CLIENT_APPROVED_AWAITING_DEVICE"
      | null;
    statusNote?: string | null;
    updatedAt: Date;
    completedAt?: Date | null;
    deliveredAt?: Date | null;
    deliveryMethod?: "PICKUP" | "DELIVERY" | "COURIER" | null;
    deliveredTo?: string | null;
    repairPath: "IN_HOUSE" | "EXTERNAL" | null;
    diagnosisNotes: string | null;
    externalDiagnosis: string | null;
    recommendationOption?:
      | "PROCEED_REPAIR"
      | "REPLACE_DEVICE"
      | "RETURN_UNREPAIRED"
      | null;
    communicationStatus?:
      | "NONE"
      | "AWAITING_RESPONSE"
      | "APPROVED"
      | "DECLINED"
      | null;
    clientConversationNote?: string | null;
    lastClientContactAt?: Date | null;
    partsNeeded: string | null;
    workDone: string | null;
    partsReplaced: string | null;
    externalTechBill: number | null;
    clientBill: number | null;
    clientPaid?: boolean;
    clientPaidAt?: Date | null;
    clientPaymentRef?: string | null;
    invoiceNumber?: string | null;
    vatApplicable?: boolean;
    externalTechFee?: number | null;
    externalPaid?: boolean;
    externalPaidAt?: Date | null;
    externalPaymentRef?: string | null;
    repairTimeline: string | null;
    timelineMinMinutes?: number | null;
    timelineMaxMinutes?: number | null;
    timelineConfidence?: "FIRM" | "ESTIMATED" | "PARTS_DEPENDENT" | null;
    timelineNote?: string | null;
    assignedTo?: { id: string; name: string; role: Role } | null;
    client?: { fullName: string; phone: string; email: string | null; organization?: string | null } | null;
    /** Credit notes on the job's invoice, in base currency. */
    clientCredited?: number;
    clientPayments?: Array<{
      id: string;
      amount: number;
      kind: string;
      method: string;
      reference: string | null;
      note: string | null;
      receivedAt: Date;
      createdBy: { name: string } | null;
      /** The receipt (or refund document) for this line. */
      docHref?: string | null;
    }>;
    technicianPayouts?: Array<{
      id: string;
      amount: number;
      method: string;
      reference: string | null;
      note: string | null;
      paidAt: Date;
      recordedBy: { name: string } | null;
    }>;
    auditLogs: Array<{
      id: string;
      action: string;
      detail: string | null;
      createdAt: Date;
      user: { name: string };
    }>;
    /** Left out for someone who may not look at them. */
    photos?: Array<{ id: string; label: string | null; visibility?: string | null }>;
    inboundMessages?: Array<{
      id: string;
      from: string;
      body: string | null;
      mediaType: string | null;
      mediaCaption: string | null;
      timestamp: Date;
      isRead: boolean;
    }>;
    outboundMessages?: Array<{
      id: string;
      to: string;
      body: string;
      type: string;
      status: string;
      sentAt: Date | null;
      createdAt: Date;
      providerDeliveryStatus: string | null;
      lastError: string | null;
    }>;
    oneTimeExternalAssignment?: {
      technicianName: string;
      phone: string;
      specialization: string | null;
      agreedRepairCost: number | null;
      expectedPartsCost: number | null;
      partsNotes: string | null;
      assignedAt: Date;
      expectedReturnAt: Date | null;
      returnedAt: Date | null;
      instructions: string | null;
      progressNotes: string | null;
      finalOutcome: string | null;
    } | null;
  };
  /** Server-rendered panels folded into the tab system instead of stacked below the page. */
  assessmentSlot?: ReactNode;
  /** A report exists and this person may download it. */
  assessmentReportReady?: boolean;
  partsSlot?: ReactNode;
  moveSlot?: ReactNode;
  /** The trade's own tools on the job (lib/trades/workspace), above the work. */
  tradeSlot?: ReactNode;
  /** Collection & delivery visits for the job, with schedule buttons. */
  visitsSlot?: ReactNode;
  portalSlot?: ReactNode;
  /** Which photos this person may add; the upload route applies the same rule. */
  canAddPhotos?: PhotosAllowed;
};

export function JobDetailTabs({ role, permissions = [], tradeStages = null, tradeWords = null, tradeHasItem = true, intakeRows = [], defaultPaymentKind = "PAYMENT", vatChoice = true, orgBaseCurrency, job, technicians, deviceHistory = [], returnTo = "/jobs", initialTab, documentTimeline = [], assessmentSlot, assessmentReportReady = false, partsSlot, moveSlot, tradeSlot, portalSlot, visitsSlot, canAddPhotos = "none" }: Props) {
  const inboundMessages = job.inboundMessages ?? [];
  const outboundMessages = job.outboundMessages ?? [];
  const unreadCount = inboundMessages.filter((m) => !m.isRead).length;
  const router = useRouter();
  // Client messages have a tab of their own (design review AA3j).
  const canSeeMessages = ["ADMIN", "OPS", "FRONT_DESK"].includes(role);
  const showMessagesTab = canSeeMessages || Boolean(portalSlot);
  const tabToSegment = (t: string): Segment =>
    t === "financials" || t === "documents"
      ? "money"
      : t === "photos" && job.photos
        ? "photos"
        : t === "messages" && showMessagesTab
          ? "messages"
          : t === "assessment" && assessmentSlot
            ? "assessment"
            : "work";
  const [segment, setSegment] = useState<Segment>(() =>
    // The front desk opens a job to take money or hand it over, so it lands
    // on Money; whoever repairs it lands on Work.
    initialTab ? tabToSegment(initialTab) : role === "FRONT_DESK" && can.viewFinancials({ role, permissions }) ? "money" : "work",
  );
  // A link to another section of the job already open (a reply in the bell).
  const [openedTab, setOpenedTab] = useState(initialTab);
  if (initialTab !== openedTab) {
    setOpenedTab(initialTab);
    if (initialTab) setSegment(tabToSegment(initialTab));
  }
  // Back-compat shim: existing setActive("financials")-style calls route to the right segment.
  const setActive = (t: string) => setSegment(tabToSegment(t));
  const [savedSection, setSavedSection] = useState<string | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [clearingBill, setClearingBill] = useState(false);
  // Live billing editor state so the VAT breakdown recomputes as you type/toggle
  // (before saving). Saved figures elsewhere still read from `job`.
  const [billInput, setBillInput] = useState<string>(job.clientBill != null ? String(job.clientBill) : "");
  const [vatInput, setVatInput] = useState<boolean>(job.vatApplicable ?? false);
  const [showOneTimeForm, setShowOneTimeForm] = useState(false);
  // Live value of the Assign-technician select. Null means "untouched —
  // derive from the saved job". Reset after each save.
  const [assignedSelect, setAssignedSelect] = useState<string | null>(null);
  const [isDiagnosisPending, startDiagnosisTransition] = useTransition();
  const [isOneTimeExternalPending, startOneTimeExternalTransition] = useTransition();
  const [isRepairPending, startRepairTransition] = useTransition();
  const [isFinancialPending, startFinancialTransition] = useTransition();
  const [isCommunicationPending, startCommunicationTransition] = useTransition();
  const [isStatusPending, startStatusTransition] = useTransition();
  const [isGeneratingDeliveryNote, startDeliveryNoteTransition] = useTransition();
  const [isSendingInvoiceDoc, startSendInvoiceDocTransition] = useTransition();
  const [confirmClose, setConfirmClose] = useState(false);
  const [completionFlowOpen, setCompletionFlowOpen] = useState(false);
  const [showAddPaymentForm, setShowAddPaymentForm] = useState(false);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  // Concurrency token echoed back by saves; refreshed on each success, reset
  // on fresh server render (render-phase adjust, not an effect).
  const jobUpdatedAtKey = job.updatedAt ? new Date(job.updatedAt).getTime() : null;
  const [timestampToken, setTimestampToken] = useState<{ key: number | null; value: string | null }>({
    key: jobUpdatedAtKey,
    value: null,
  });
  if (timestampToken.key !== jobUpdatedAtKey) {
    setTimestampToken({ key: jobUpdatedAtKey, value: null });
  }

  useEffect(() => {
    if (!savedSection) return;
    const timer = setTimeout(() => setSavedSection(null), 2000);
    return () => clearTimeout(timer);
  }, [savedSection]);
  const permissionUser = { role, permissions };
  const canViewFinancials = can.viewFinancials(permissionUser);
  const canViewCosts = can.viewCosts(permissionUser);
  const canManageFinancials = can.approveInvoices(permissionUser);
  const canStartRepair = can.createJob(permissionUser);
  const canGenerateJobCard = can.generateJobCards(permissionUser);
  const canGenerateQuotation =
    ["ADMIN", "OPS", "TECHNICIAN_INTERNAL"].includes(role) ||
    canViewFinancials ||
    can.viewApprovedCost(permissionUser);
  const canGenerateInvoice = ["ADMIN", "OPS"].includes(role) || canManageFinancials;
  const canViewJobDocuments =
    canViewFinancials ||
    canGenerateJobCard ||
    canGenerateQuotation ||
    ["ADMIN", "OPS", "FRONT_DESK", "SALES", "SALES_MANAGER"].includes(role);

  const isSoftwareJob = (job.serviceType ?? "HARDWARE") !== "HARDWARE";
  const canManagePayouts = role === "ADMIN" || can.reviewExternalBills(permissionUser);
  const canAssignJobs = can.assignJobs(permissionUser);
  const canUpdateClientCommunication = can.approveWork(permissionUser);
  const isIntake = role === "FRONT_DESK";
  const canEditRepairLog = can.editRepairLog(permissionUser);

  function handleStatusUpdateResult(
    res: { error?: string; statusChangedTo?: JobStatus },
    explicitNextStatus?: JobStatus,
  ) {
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success("Status updated");
    acceptFreshTimestamp(res);
    setSavedSection("status");
    const changedTo = res.statusChangedTo ?? explicitNextStatus;
    if (
      shouldOpenJobCompletionFlow({
        statusChangedTo: changedTo,
        canManageFinancials,
        clientBill: job.clientBill,
      })
    ) {
      setCompletionFlowOpen(true);
    }
    router.refresh();
  }

  const visibleTabs = tabs.filter((tab) => {
    if (tab === "client") return role !== "TECHNICIAN_EXTERNAL";
    if (tab === "financials") return canViewFinancials;
    if (tab === "documents") return canViewJobDocuments;
    if (tab === "timeline") return ["ADMIN", "OPS", "FRONT_DESK"].includes(role) || can.viewClientInfo(permissionUser);
    if ((tab === "diagnosis" || tab === "repair") && isIntake) return false;
    if (tab === "messages") return ["ADMIN", "OPS", "FRONT_DESK"].includes(role);
    return true;
  });

  const statusKey = normalizeJobStatus(job.status);
  // Offer only what the server will accept for this role: the same lifecycle
  // module decides both, so every button shown is a move the server takes.
  // A business with trade stages moves by stage (lib/trades/stage-moves.ts):
  // the main move is the next stage, and the status it sits on stands in for
  // it wherever this page reasons by status. Repair keeps its status table.
  const staged = Boolean(tradeStages && tradeStages.length > 0);
  const stageJob = { stageKey: job.stageKey ?? null, status: job.status };
  const hereStage = staged ? currentStage(tradeStages!, stageJob) : undefined;
  const primaryStage = staged ? primaryNextStage(tradeStages!, stageJob, permissionUser) : null;
  const workerWord = tradeWords?.worker ?? "technician";
  // A clearing agent releases a consignment; there is nothing to hand over.
  const handOverLabel = tradeHasItem ? "Hand over to client" : "Mark as released";
  const Worker = workerWord.charAt(0).toUpperCase() + workerWord.slice(1);
  // The work section is named for the trade's own checking stage (Design,
  // Assessment); a trade without one keeps it as plain notes.
  const workTitle = staged ? tradeStages!.find((s) => s.phase === "DIAGNOSING")?.label ?? "Work notes" : "Diagnosis";
  const backStages = staged
    ? nextStages(tradeStages!, stageJob, permissionUser).filter((s) => s.key !== primaryStage?.key)
    : [];
  const statusActions: JobStatus[] = staged
    ? [
        ...(primaryStage ? [primaryStage.phase as JobStatus] : []),
        ...(mayCancel(stageJob, permissionUser) ? (["CLOSED"] as JobStatus[]) : []),
      ]
    // Work never starts unpriced: In repair waits for a price (lib/jobs/lifecycle).
    : nextJobStatuses(job.status, permissionUser).filter((to) => !needsPriceFirst(job.status, to, job.clientBill));
  // The big button follows the happy path (IN_REPAIR → READY_FOR_PICKUP, not
  // the WAITING_FOR_PARTS side branch that leads the raw list), so repeated
  // presses walk the job to completion. Alternates still list everything.
  // Close is never the main button: it asks first, from More. A job waiting
  // for its price shows a price prompt in the main button's place.
  const primaryStatusActionRaw = staged ? ((primaryStage?.phase as JobStatus | undefined) ?? null) : primaryNextStatus(job.status, statusActions);
  const primaryStatusAction = primaryStatusActionRaw === "CLOSED" ? null : primaryStatusActionRaw;
  const waitsForPrice = !staged && needsPriceFirst(job.status, "IN_REPAIR", job.clientBill) && nextJobStatuses(job.status, permissionUser).includes("IN_REPAIR");
  // The diagnosis card advances only during the diagnosis phase; later the
  // card is Save-only and moves happen from the progress bar.
  const diagnosisAdvanceTo = !staged && ["RECEIVED", "DIAGNOSING", "REFERRED"].includes(job.status)
    ? primaryStatusAction
    : null;
  const isTerminal = job.status === "COMPLETED" || job.status === "CLOSED";
  const vatApplicable = job.vatApplicable ?? false;
  const clientBillValue = typeof job.clientBill === "number" ? job.clientBill : 0;
  const clientPayments = job.clientPayments ?? [];
  const totalClientPaid = clientPayments.reduce((sum, payment) => sum + (payment.kind === "REFUND" ? -1 : 1) * payment.amount, 0);
  // total - credited - net paid (lib/commercial/amount-owed): a returned and
  // refunded item is neither owed nor paid.
  const clientCredited = job.clientCredited ?? 0;
  const clientBalanceDue = clientBillValue - clientCredited - totalClientPaid;
  // For a trade, below zero is the client's credit (a cancelled job's
  // deposit), not a debt. Repair shows its balance as it always has.
  const showsCredit = staged && clientBalanceDue < 0;
  const balanceLabel = showsCredit ? "Client credit" : "Balance due";
  const balanceShown = formatMoney(showsCredit ? -clientBalanceDue : clientBalanceDue, orgBaseCurrency);
  const paymentStatus =
    clientBillValue <= 0
      ? "No bill set"
      : clientCredited > 0 && clientBalanceDue <= 0
        ? clientBalanceDue < 0 ? "Credit in client's favour" : "Settled (credited)"
        : totalClientPaid <= 0
          ? "Unpaid"
          : clientBalanceDue > 0
            ? "Partially paid"
            : clientBalanceDue === 0
              ? "Paid"
              : "Overpaid";
  const technicianPayouts = job.technicianPayouts ?? [];
  const technicianCost = resolveTechCost(job.externalTechFee, job.externalTechBill);
  const technicianPaidFromHistory = technicianPayouts.reduce((sum, payout) => sum + payout.amount, 0);
  const technicianPaid = Math.max(technicianPaidFromHistory, job.externalPaid && technicianCost > 0 ? technicianCost : 0);
  const technicianPayoutStatus =
    technicianCost <= 0
      ? "No cost set"
      : technicianPaid <= 0
        ? "Unpaid"
        : technicianPaid < technicianCost
          ? "Partially paid"
          : technicianPaid === technicianCost
            ? "Paid"
            : "Overpaid";
  const repairCostBeforeVat = vatApplicable ? clientBillValue / 1.18 : clientBillValue;
  const vatAmount = vatApplicable ? Math.max(clientBillValue - repairCostBeforeVat, 0) : 0;
  // Live editor figures (recompute instantly from the form inputs, pre-save).
  const liveBill = Number(billInput) || 0;
  const liveBaseBeforeVat = vatInput ? liveBill / 1.18 : liveBill;
  const liveVatAmount = vatInput ? Math.max(liveBill - liveBaseBeforeVat, 0) : 0;
  const hasPayoutControls = canManagePayouts && job.repairPath === "EXTERNAL";
  const quotationEligibleByStatus = canGenerateQuotationForStatus(job.status);
  const invoiceEligibleByStatus = canGenerateInvoiceForStatus(job.status);
  const showJobCardAction = canGenerateJobCard;
  const showQuotationAction = canGenerateQuotation && quotationEligibleByStatus;
  const showInvoiceAction = canGenerateInvoice && invoiceEligibleByStatus;
  // One-click delivery note: only once the invoice exists, and hidden once a
  // note already exists (the timeline links out to it instead).
  const invoiceGenerated = documentTimeline.some((entry) => entry.kind === "invoice");
  const deliveryNoteExists = documentTimeline.some((entry) => entry.kind === "delivery_note");
  const showDeliveryNoteAction = canGenerateInvoice && invoiceGenerated && !deliveryNoteExists;
  // Co-locate the "send the invoice" action on the Money tab (it also lived only
  // under Messages) so generating and sending happen from one place.
  const canSendInvoiceDoc = canGenerateInvoice && invoiceEligibleByStatus && !isIntake;
  function sendInvoiceFromMoney(channel: "whatsapp" | "email") {
    startSendInvoiceDocTransition(async () => {
      const res = channel === "whatsapp"
        ? await sendInvoiceViaWhatsAppAction(job.id)
        : await sendInvoiceViaEmailAction(job.id);
      if (!res.success) { toast.error(res.error ?? "Could not send invoice"); return; }
      toast.success(channel === "whatsapp" ? "Invoice sent on WhatsApp" : "Invoice emailed to client");
      router.refresh();
    });
  }

  // The one thing to do next follows the job's state: a finished job that
  // still owes money is paid for first, then handed over. Documents live in
  // the More menu and on the Money tab.
  const paymentDue =
    canManageFinancials &&
    clientBillValue > 0 &&
    clientBalanceDue > 0 &&
    ["READY_FOR_PICKUP", "DELIVERED", "COMPLETED"].includes(job.status);
  const canHandOver = job.status === "READY_FOR_PICKUP" && primaryStatusAction !== null;
  function openPayment() {
    setActive("financials");
    setShowAddPaymentForm(true);
    // The form mounts with the tab; wait for it before moving to it.
    setTimeout(() => {
      const amount = document.getElementById("f-amount");
      amount?.scrollIntoView({ block: "center" });
      amount?.focus({ preventScroll: true });
    }, 80);
  }
  /** Adds the stage a move goes to, for a business with trade stages. */
  function withStage(fd: FormData, stage: TradeStage | null | undefined) {
    if (staged && stage) fd.set("nextStage", stage.key);
  }
  function moveStage(stage: TradeStage) {
    const fd = new FormData();
    fd.set("jobId", job.id);
    fd.set("nextStatus", stage.phase);
    withStage(fd, stage);
    fd.set("expectedUpdatedAt", expectedUpdatedAt);
    startStatusTransition(async () => {
      const res = await updateJobAction(fd);
      handleStatusUpdateResult(res, stage.phase as JobStatus);
    });
  }
  function moveStatus(next: JobStatus) {
    const fd = new FormData();
    fd.set("jobId", job.id);
    fd.set("nextStatus", next);
    fd.set("expectedUpdatedAt", expectedUpdatedAt);
    startStatusTransition(async () => {
      const res = await updateJobAction(fd);
      handleStatusUpdateResult(res, next);
    });
  }
  // Every other move from here. One main button per step; these sit under
  // More (design review AA3c).
  const otherMoves = isTerminal || isIntake ? [] : statusActions.filter((st) => st !== primaryStatusAction);
  const runMove = (st: JobStatus) => (st === "CLOSED" ? setConfirmClose(true) : moveStatus(st));
  // The moves under More, as buttons: earlier stages and Close for a staged
  // trade, every other status move for repair.
  const otherMoveItems: Array<{ key: string; label: string; run: () => void }> = staged
    ? [
        ...(isTerminal || isIntake ? [] : backStages).map((s) => ({ key: s.key, label: `Back to ${s.label.toLowerCase()}`, run: () => moveStage(s) })),
        ...otherMoves.filter((st) => st === "CLOSED").map((st) => ({ key: st, label: "Close job", run: () => runMove(st) })),
      ]
    : otherMoves.map((st) => ({ key: st, label: `Move to ${prettyEnum(st).toLowerCase()}`, run: () => runMove(st) }));
  const scrollToHandover = () => document.getElementById("job-handover")?.scrollIntoView({ behavior: "smooth", block: "center" });
  const mobilePrimaryAction = paymentDue
    ? { type: "pay" as const, label: "Take payment" }
    : canHandOver && primaryStatusAction
      ? { type: "handover" as const, label: handOverLabel }
      : invoiceEligibleByStatus
        ? null
        : showQuotationAction
          ? { type: "link" as const, label: "Open quotation", href: `/api/jobs/${job.id}/quotation` }
          : showJobCardAction
            ? { type: "link" as const, label: "Print job card", href: `/api/jobs/${job.id}/job-card` }
            : null;

  const expectedUpdatedAt = timestampToken.value ?? new Date(job.updatedAt).toISOString();
  function acceptFreshTimestamp(res: unknown) {
    if (res && typeof res === "object" && "updatedAt" in res) {
      const stamp = (res as { updatedAt?: unknown }).updatedAt;
      if (typeof stamp === "string" && stamp) setTimestampToken({ key: jobUpdatedAtKey, value: stamp });
    }
  }
  const assignedRole = job.assignedTo?.role;
  const diagnosisMode: "internal" | "external" =
    assignedRole === "TECHNICIAN_EXTERNAL"
      ? "external"
      : assignedRole
          ? "internal"
          : job.repairPath === "EXTERNAL"
            ? "external"
            : "internal";
  // Technicians see only their own flow's box; everyone else sees the box
  // matching the assigned technician (both submit, the hidden one untouched).
  const canSeeBothDiagnoses =
    role !== "TECHNICIAN_INTERNAL" &&
    role !== "TECHNICIAN_EXTERNAL" &&
    role !== "TECH_FIELD";
  // The notes box follows the technician picked above, so notes land in the
  // column matching the assignment. Falls back to the saved job when the
  // select is untouched or absent.
  const liveDiagnosisMode: "internal" | "external" = (() => {
    if (!canAssignJobs || assignedSelect === null) return diagnosisMode;
    if (assignedSelect === "__one_time__" || assignedSelect === "__one_time_current__") return "external";
    if (!assignedSelect) return job.repairPath === "EXTERNAL" ? "external" : "internal";
    const picked = technicians.find((t) => t.id === assignedSelect);
    if (!picked) return diagnosisMode;
    return picked.role === "TECHNICIAN_EXTERNAL" ? "external" : "internal";
  })();
  const showInternalDiagnosis =
    canSeeBothDiagnoses || (role !== "TECHNICIAN_EXTERNAL" && diagnosisMode !== "external");
  const showExternalDiagnosis = canSeeBothDiagnoses || diagnosisMode !== "internal";
  // What the staff editor displays: single box following the dropdown.
  const displayInternalDiagnosis = !canSeeBothDiagnoses
    ? showInternalDiagnosis
    : liveDiagnosisMode !== "external";
  const displayExternalDiagnosis = !canSeeBothDiagnoses
    ? showExternalDiagnosis
    : liveDiagnosisMode !== "internal";
  // Server persists diagnosis for ADMIN/OPS, so the button matches it.
  const canSaveDiagnosis = can.editDiagnosis(permissionUser) || role === "OPS" || role === "ADMIN";
  // A trade's own word for the person doing the work (mechanic, tailor).
  const outsideWord = staged ? `Outside ${workerWord}` : "Outside technician";
  // Shown when nobody has the job yet; read back to show "Unassigned".
  const NO_ONE_ASSIGNED = staged ? `No ${workerWord} assigned yet.` : "No technician assigned yet.";
  const derivedRepairPath = assignedRole
    ? diagnosisMode === "external"
      ? outsideWord
      : "Our workshop"
    : job.repairPath === "EXTERNAL"
      ? `${outsideWord}, none assigned yet`
      : job.repairPath === "IN_HOUSE"
        ? "Our workshop, none assigned yet"
        : "Not set";
  const repairCostLabel = staged ? "Work cost" : "Tech cost";
  // A ready job has left repair: the last step reads "Ready" until the device
  // is handed over, then "Complete".
  const isReady = job.status === "READY_FOR_PICKUP";
  // A staged trade shows its own stages on the rail; a closed job keeps the
  // repair rail, which has a Closed end.
  const railStaged = staged && job.status !== "CLOSED";
  // A cancelled trade job keeps its own stages up to where it stopped, then
  // Cancelled; it never falls back to repair's rail.
  const cancelledAt = staged && job.status === "CLOSED" ? Math.max(0, hereStage ? tradeStages!.indexOf(hereStage) : 0) : -1;
  const stageLabels = railStaged
    ? tradeStages!.map((s) => s.label)
    : cancelledAt >= 0
      ? [...tradeStages!.slice(0, cancelledAt + 1).map((s) => s.label), "Cancelled"]
      : ["Intake", "Diagnosis", "Approval", "Repair", job.status === "CLOSED" ? "Closed" : isReady ? "Ready" : "Complete"];
  const currentStageIndex = railStaged
    ? Math.max(0, hereStage ? tradeStages!.indexOf(hereStage) : 0)
    : cancelledAt >= 0
      ? cancelledAt + 1
      : isReady ? 4 : jobStageIndex(job.status);
  const nextActionByStatus: Record<ReturnType<typeof normalizeJobStatus>, string> = {
    RECEIVED: "Start diagnosis",
    DIAGNOSING: "Record what is wrong",
    REFERRED: "Record who it was sent to and why",
    AWAITING_APPROVAL: "Record client approval decision",
    IN_REPAIR: "Update repair log and progress",
    READY_FOR_PICKUP: handOverLabel,
    COMPLETED: "Archive and invoice follow-up only",
    CLOSED: "No further workflow action",
  };
  const primaryActionLabel = staged
    ? primaryStage
      ? `Move to ${primaryStage.label.toLowerCase()}`
      : job.status === "CLOSED" ? "No further workflow action" : "No further step"
    : nextActionByStatus[statusKey];
  const statusAgeHours = hoursSince(job.updatedAt);
  const watchLabel = statusWatchLabel(job.status, statusAgeHours);
  const etaValue = job.repairTimeline
    ? `${job.repairTimeline}${job.timelineConfidence ? ` (${prettyEnum(job.timelineConfidence)})` : ""}`
    : "Not set";
  const clientDecision = communicationLabel(job.communicationStatus);
  const recommendation = recommendationLabel(job.recommendationOption, staged);
  const assignedLabel = job.assignedTo?.name
    ? job.assignedTo.name
    : job.oneTimeExternalAssignment?.technicianName
      ? `One-time external: ${job.oneTimeExternalAssignment.technicianName}`
      : NO_ONE_ASSIGNED;
  // Delivery record (shown once captured at handover) — display only.
  const deliveryMethodLabel =
    job.deliveryMethod === "PICKUP" ? (staged ? "Client collected" : "Client pickup")
    : job.deliveryMethod === "DELIVERY" ? "We delivered"
    : job.deliveryMethod === "COURIER" ? "Courier"
    : null;
  const deliveryWhen = job.deliveredAt ?? job.completedAt ?? null;
  const deliveryDate = deliveryWhen
    ? formatEATMediumDate(deliveryWhen)
    : null;
  const hasDelivery = Boolean(job.deliveryMethod || job.deliveredTo);
  const openSections = openWorkSections(job.status, { hasDiagnosis: Boolean(job.diagnosisNotes || job.externalDiagnosis) });
  const attentionItems = jobAttentionItems({
    staged,
    status: job.status,
    hasEta: Boolean(job.repairTimeline),
    communicationStatus: job.communicationStatus ?? null,
    hasClientContact: Boolean(job.lastClientContactAt),
    hasDiagnosis: Boolean(job.diagnosisNotes || job.externalDiagnosis),
    hasPartsNote: Boolean(job.partsNeeded),
    invoiced: Boolean(job.invoiceNumber),
    billValue: clientBillValue,
    balanceDue: clientBalanceDue,
  });
  const quickOverviewGroups = [
    {
      title: "Job Status",
      rows: [
        ["Current status", hereStage && job.status !== "CLOSED" ? hereStage.label : prettyEnum(job.status)],
        ["Next action", primaryActionLabel],
        ["ETA", etaValue],
      ],
    },
    {
      title: "People",
      rows: [
        [`Assigned ${workerWord}`, assignedLabel],
        ["Last client contact", job.lastClientContactAt ? formatUtcDateTime(job.lastClientContactAt) : "Not recorded"],
        ["Client decision", clientDecision],
      ],
    },
    {
      title: "Money",
      rows: [
        ["Client bill", formatMoney(clientBillValue, orgBaseCurrency)],
        ...(clientCredited > 0 ? [["Credited", formatMoney(clientCredited, orgBaseCurrency)] as [string, string]] : []),
        ["Amount paid", formatMoney(totalClientPaid, orgBaseCurrency)],
        [balanceLabel, balanceShown],
        ["Payment status", paymentStatus],
      ],
    },
    {
      title: staged ? "Handling" : "Repair Handling",
      rows: [
        [staged ? "Who does the work" : "Repair path", derivedRepairPath],
        ["Recommendation", recommendation],
        ["Attention", attentionItems.length ? `${attentionItems.length} item(s)` : "None"],
      ],
    },
  ];

  const canManageOneTimeExternal = role === "ADMIN" || role === "OPS" || role === "TECHNICIAN_INTERNAL";
  const oneTimeExternal = job.oneTimeExternalAssignment ?? null;
  const showOneTimeExternalPanel =
    canManageOneTimeExternal &&
    (
      showOneTimeForm ||
      Boolean(oneTimeExternal)
    );
  const oneTimeStatusOptions: Array<{ value: JobStatus; label: string }> = [
    { value: "REFERRED", label: `Sent to another ${workerWord}` },
    { value: "COMPLETED", label: "Completed" },
  ];

  function dateInputValue(value: Date | null | undefined) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return eatDateKey(date);
  }

  return (
    // pb clears the fixed mobile action bar so no tab's last control (status
    // buttons, or the workflow Save on a completed job) hides beneath it.
    <div className="jobdetail-cal min-w-0 space-y-4 pb-28 lg:pb-0">
      {/* ── Canonical record action bar (desktop): Back · Repair Job # · status · actions ── */}
      <div className="hidden lg:block">
        <RecordActionBar
          backHref={returnTo}
          title={staged ? `Job ${job.jobNumber}` : `Repair Job ${job.jobNumber}`}
          status={{ label: hereStage && job.status !== "CLOSED" ? hereStage.label : prettyEnum(normalizeJobStatus(job.status)), tone: JOB_BAR_TONE[normalizeJobStatus(job.status)] }}
          primary={
            paymentDue ? (
              <button type="button" onClick={openPayment} className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold">
                Take payment
              </button>
            ) : null
          }
          overflow={otherMoveItems.length > 0 ? (
            <RowActionsMenu label="More actions">
              <div className="py-1 text-left">
                {otherMoveItems.map((move) => (
                  <button
                    key={move.key}
                    type="button"
                    disabled={isStatusPending}
                    onClick={() => { closeRowMenus(); move.run(); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--panel-strong)] disabled:opacity-60"
                  >
                    {move.label}
                  </button>
                ))}
              </div>
            </RowActionsMenu>
          ) : null}
          secondary={
            <>
              <StatusShareButton jobNumber={job.jobNumber} />
              {role !== "TECHNICIAN_EXTERNAL" ? (
                <button type="button" onClick={() => router.push(`/jobs/${linkRef(job.jobNumber, job.id)}/edit`)} className="btn-premium-secondary rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold">
                  Edit
                </button>
              ) : null}
            </>
          }
        />
      </div>

      {/* ── DESKTOP next-step strip: the primary action + every valid alternative ── */}
      <div className="hidden overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] lg:block">
        <div className="flex items-center gap-4 px-4 py-3">
          <div className="flex flex-1 items-center">
            {stageLabels.map((label, i) => (
              <div key={label} className={`flex items-center ${i < stageLabels.length - 1 ? "flex-1" : ""}`}>
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    i < currentStageIndex
                      ? "bg-emerald-500"
                      : i === currentStageIndex
                        ? "bg-[var(--accent)] ring-2 ring-[var(--accent)]/30"
                        : "bg-[var(--panel-strong)] ring-1 ring-[var(--line)]"
                  }`} />
                  <span className={`whitespace-nowrap text-[0.75rem] font-bold ${
                    i === currentStageIndex ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                  }`}>{label}</span>
                </span>
                {i < stageLabels.length - 1 && (
                  <span className={`mx-2 h-px flex-1 ${i < currentStageIndex ? "bg-emerald-500" : "bg-[var(--line)]"}`} />
                )}
              </div>
            ))}
          </div>
          {!isTerminal && primaryStatusAction ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                // At Ready the hand-over form below takes who collected it.
                if (canHandOver) { scrollToHandover(); return; }
                const fd = new FormData();
                fd.set("jobId", job.id);
                fd.set("nextStatus", primaryStatusAction);
                withStage(fd, primaryStage);
                fd.set("expectedUpdatedAt", expectedUpdatedAt);
                startStatusTransition(async () => {
                  const res = await updateJobAction(fd);
                  handleStatusUpdateResult(res, primaryStatusAction);
                });
              }}
            >
              <SubmitButton bare disabled={isStatusPending} className={`${paymentDue ? "btn-premium-secondary" : "btn-premium"} flex shrink-0 items-center gap-2 rounded-lg px-5 py-2.5 text-[0.8125rem] font-semibold transition active:scale-[0.98] disabled:opacity-60`}>
                {isStatusPending ? "Updating…" : (
                  <>
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/></svg>
                    {primaryActionLabel}
                  </>
                )}
              </SubmitButton>
            </form>
          ) : waitsForPrice && !isTerminal ? (
            <button type="button" onClick={() => setSegment("money")} className="btn-premium flex shrink-0 items-center gap-2 rounded-lg px-5 py-2.5 text-[0.8125rem] font-semibold">
              Set the price for approval
            </button>
          ) : isTerminal ? (
            <div className="flex shrink-0 items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-500"><polyline points="20 6 9 17 4 12"/></svg>
              <span className="text-[0.8125rem] font-semibold text-emerald-600">{prettyEnum(job.status)}</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* ── MOBILE HERO (compact) ── */}
      <div className={`${panelShellClass} lg:hidden`}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <JobStatusBadge status={job.status} label={hereStage && job.status !== "CLOSED" ? hereStage.label : undefined} staged={staged} />
              <span className="mono text-[0.8125rem] text-[var(--ink-muted)]">{docNo(job.jobNumber)}</span>
            </div>
            <h1 className="text-[1.375rem] font-black leading-tight tracking-tight text-[var(--ink)]">
              {shownDeviceName(job.brand, job.model) || job.deviceType}
            </h1>
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-[var(--ink-muted)]">{job.issueDescription}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-[var(--ink-muted)]">
              {role !== "TECHNICIAN_EXTERNAL" && job.client ? (
                <span className="inline-flex items-center gap-1">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                  <strong className="text-[var(--ink)]">{clientDisplayName(job.client)}</strong>
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                <strong className="text-[var(--ink)]">{
                  assignedLabel === NO_ONE_ASSIGNED ? "Unassigned" : assignedLabel
                }</strong>
              </span>
            </div>
          </div>
          {role !== "TECHNICIAN_EXTERNAL" ? (
            <button type="button" onClick={() => router.push(`/jobs/${linkRef(job.jobNumber, job.id)}/edit`)}
              className="shrink-0 rounded-lg bg-[var(--panel-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition active:opacity-70">
              Edit
            </button>
          ) : null}
        </div>
      </div>

      {/* ── MOBILE PROGRESS + PRIMARY CTA ── */}
      <div className="lg:hidden space-y-3">
        {/* Slim progress dots with labels */}
        <div className="flex items-start px-1">
          {/* Every stage gets an equal share and its label is bounded by that
              share. The last stage previously had no width constraint, so at
              375px "Complete" ran 17px past the edge and an ancestor's
              overflow-hidden quietly cut it in half. The label also dropped to
              10px: at 13px with wide tracking, five stages could not fit a
              phone no matter how the space was divided. */}
          {stageLabels.map((label, i) => (
            <div key={label} className="flex min-w-0 flex-1 items-start">
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <div className={`h-2.5 w-2.5 rounded-full ring-2 ring-offset-1 ring-offset-[var(--bg)] ${
                  i < currentStageIndex
                    ? "bg-emerald-500 ring-emerald-500/40"
                    : i === currentStageIndex
                      ? "bg-[var(--accent)] ring-[var(--accent)]/40"
                      : "bg-[var(--panel-strong)] ring-[var(--line)]"
                }`} />
                {/* Sentence case, not caps: letterforms are about
                    15% wider, which was the difference between "Diagnosis"
                    fitting its column and ellipsing to "Diagnos…". */}
                <p className={`mt-1 w-full truncate text-center text-[0.6875rem] font-semibold leading-none ${
                  i === currentStageIndex ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                }`}>{label}</p>
              </div>
              {i < stageLabels.length - 1 && (
                // Fixed width, not flex-1: as a flex sibling of the label column
                // the connector claimed half of every stage's share, squeezing
                // "Diagnosis" into 31px and ellipsing it.
                <div className={`mt-[4px] h-px w-2 shrink-0 ${
                  i < currentStageIndex ? "bg-emerald-500" : "bg-[var(--line)]"
                }`} />
              )}
            </div>
          ))}
        </div>

        {/* Primary workflow CTA */}
        {!isTerminal && primaryStatusAction ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            const fd = new FormData();
            fd.set("jobId", job.id);
            fd.set("nextStatus", primaryStatusAction);
            withStage(fd, primaryStage);
            fd.set("expectedUpdatedAt", expectedUpdatedAt);
            startStatusTransition(async () => {
              const res = await updateJobAction(fd);
              handleStatusUpdateResult(res, primaryStatusAction);
            });
          }}>
            <SubmitButton bare disabled={isStatusPending}
 className={`${paymentDue ? "btn-premium-secondary" : "btn-premium"} flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition-transform active:scale-[0.98] disabled:opacity-60`}>
              {isStatusPending ? (
                <span>Updating…</span>
              ) : (
                <>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/></svg>
                  {primaryActionLabel}
                </>
              )}
            </SubmitButton>
          </form>
        ) : waitsForPrice && !isTerminal ? (
          <button type="button" onClick={() => setSegment("money")} className="btn-premium flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold">
            Set the price for approval
          </button>
        ) : isTerminal ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-500"><polyline points="20 6 9 17 4 12"/></svg>
            <p className="text-sm font-semibold text-emerald-600">{prettyEnum(job.status)}</p>
          </div>
        ) : null}

        {/* Everything asking for attention, in one block.
            The status-age alert and each nudge used to be its own bordered
            amber card. Stacked, four boxes read as four unrelated alarms
            rather than one list, and the borders did work that a single
            surface plus hairlines does more quietly. */}
        {watchLabel || attentionItems.length > 0 ? (
          <section
            aria-label="Needs attention"
            className="overflow-hidden rounded-xl border border-amber-500/25 bg-amber-500/[0.06]"
          >
            <p className="px-3 pt-2.5 text-[0.6875rem] font-bold text-amber-700 dark:text-amber-400">
              Needs attention
            </p>
            <div className="mt-1 divide-y divide-amber-500/15">
              {watchLabel ? (
                <div className="flex items-start gap-2.5 px-3 py-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                  <p className="text-xs font-semibold text-[var(--ink)]">
                    {watchLabel} · {formatElapsedHours(statusAgeHours)} in this state
                  </p>
                </div>
              ) : null}
              {attentionItems.map((item) => (
                <button key={item.label} type="button" onClick={() => setActive(item.tab)}
                  className="flex w-full items-start gap-2.5 px-3 py-2 text-left active:bg-amber-500/10">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--ink)]">{item.label}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {/* One surface, four figures.
            These were four separately filled and bordered tiles, which gave
            equal visual weight to four halves of a single summary. The labels
            also outsized the values they described. Balance keeps its colour —
            money owed is worth the one accent here — but as text rather than
            another box. */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-[var(--panel-strong)] px-3.5 py-3">
          <div className="min-w-0">
            <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">ETA</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold text-[var(--ink)]">{etaValue}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">{Worker}</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold text-[var(--ink)]">{
              assignedLabel === NO_ONE_ASSIGNED ? "Unassigned" : assignedLabel
            }</dd>
          </div>
          {canViewFinancials ? (
            <>
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Total bill</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-[var(--ink)]">
                  {clientBillValue > 0 ? `${formatMoney(clientBillValue, orgBaseCurrency)}` : "Not set"}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Balance</dt>
                <dd className={`mt-0.5 truncate text-sm font-semibold tabular-nums ${
                  clientBalanceDue > 0 ? "text-red-500"
                  : clientBillValue > 0 ? "text-emerald-600 dark:text-emerald-400"
                  : "text-[var(--ink)]"
                }`}>
                  {paymentStatus === "Paid" ? "Paid ✓"
                   : paymentStatus === "No bill set" ? "—"
                   : `${formatMoney(clientBalanceDue, orgBaseCurrency)}`}
                </dd>
              </div>
            </>
          ) : null}
        </dl>

        {/* Share button */}
        <div className="flex flex-wrap gap-2">
          <StatusShareButton jobNumber={job.jobNumber} />
        </div>
      </div>

      {/* ── Two-column console: context rail | work segments ──
          Source order is rail-then-work because that is the desktop reading
          order, left column first. On a phone the columns stack, which put the
          client, money and delivery cards between the reader and the tabs they
          came to use, so the order flips below lg. */}
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
      <aside className="order-2 space-y-3 lg:order-1 lg:sticky lg:top-4">
        {/* Device — desktop only. On a phone the hero card above already gives
            the device, the client, the technician and the FULL issue text,
            where this shows a 90-character preview. Repeating it was a card's
            worth of scrolling to say the same thing less well. */}
        <div className="hidden dc-card p-4 lg:block">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--panel-strong)] text-[var(--ink-muted)]">
              {job.photos?.[0]?.id ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/photos/${job.photos[0].id}`} alt={tradeWords ? tradeWords.item : "Device"} className="h-full w-full object-cover" />
              ) : (
                staged ? (
                  // A trade's job is not a phone: a plain box for its item.
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="M3 8l9 5 9-5"/><line x1="12" y1="13" x2="12" y2="21"/></svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
                )
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[0.875rem] font-bold text-[var(--ink)]">{shownDeviceName(job.brand, job.model) || (staged ? (tradeWords?.item ?? "Item") : job.deviceType)}</p>
              <p className="mt-0.5 text-[0.71875rem] leading-snug text-[var(--ink-muted)] [overflow-wrap:anywhere]">{previewText(job.issueDescription, 90)}</p>
            </div>
          </div>
        </div>

        {/* The trade's intake answers: a garage's plate and insurer, a
            tailor's measurements, a printer's quantity and size. */}
        {intakeRows.length > 0 ? (
          <div className="dc-card p-4">
            <p className="mb-2 text-[0.625rem] font-bold text-[var(--ink-muted)]">Details</p>
            <dl className="space-y-1.5">
              {intakeRows.map((row) => (
                <div key={row.key} className="flex items-baseline justify-between gap-3">
                  <dt className="text-[0.71875rem] text-[var(--ink-muted)]">{row.label}</dt>
                  <dd className="min-w-0 text-right text-[0.78125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}

        {/* Client & technician */}
        <div className="dc-card p-4">
          {/* The names are in the phone's header already; there this card is
              just the ways to reach the client. */}
          <p className="mb-3 hidden text-[0.625rem] font-bold text-[var(--ink-muted)] lg:block">Client &amp; {workerWord}</p>
          <div className="hidden items-center justify-between gap-2 border-b border-[var(--line)] pb-2 lg:flex">
            <span className="text-[0.71875rem] text-[var(--ink-muted)]">Client</span>
            {/* Linked only for those the client page lets in (can.viewClientInfo there). */}
            {job.client && job.clientId && can.viewClientInfo(permissionUser) ? (
              <a href={`/clients/${shortId(job.clientId)}`} className="truncate text-[0.78125rem] font-semibold text-[var(--ink)] hover:text-[var(--accent)]">{clientDisplayName(job.client, "No client")}</a>
            ) : (
              <span className="truncate text-[0.78125rem] font-semibold text-[var(--ink)]">{clientDisplayName(job.client, "No client")}</span>
            )}
          </div>
          <div className="hidden items-center justify-between gap-2 pt-2 lg:flex">
            <span className="text-[0.71875rem] text-[var(--ink-muted)]">{Worker}</span>
            <span className="truncate text-[0.78125rem] font-semibold text-[var(--ink)]">{assignedLabel === NO_ONE_ASSIGNED ? "Unassigned" : assignedLabel}</span>
          </div>
          {job.client?.phone ? (
            <div className="mt-3 flex gap-2">
              <a href={`tel:${job.client.phone}`} className="flex flex-1 items-center justify-center rounded-lg bg-[var(--panel-strong)] py-2 text-[0.71875rem] font-semibold text-[var(--ink)]">Call</a>
              <a href={`https://wa.me/${job.client.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center rounded-lg bg-emerald-500/12 py-2 text-[0.71875rem] font-semibold text-emerald-600">WhatsApp</a>
              {job.client.email ? (
                <a href={`mailto:${job.client.email}`} className="flex flex-1 items-center justify-center rounded-lg bg-[var(--panel-strong)] py-2 text-[0.71875rem] font-semibold text-[var(--ink)]">Email</a>
              ) : null}
            </div>
          ) : null}
          {/* Repeat customers are the common case: starting here carries the
              client through, so nobody makes a second record for them. */}
          {job.client && job.clientId && canStartRepair ? (
            <a href={`/jobs/new?clientId=${job.clientId}`} className="mt-3 block text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">New job for this client</a>
          ) : null}
        </div>

        {/* Collection & delivery (field visits for this job) */}
        {visitsSlot}

        {/* Money */}
        {canViewFinancials ? (
          <div className="dc-card p-4">
            <p className="mb-3 text-[0.625rem] font-bold text-[var(--ink-muted)]">Money</p>
            <div className="space-y-2">
              {/* With the currency, in ink; colour only when money is owed. */}
              <div className="flex items-center justify-between"><span className="text-[0.75rem] text-[var(--ink-muted)]">Client bill</span><span className="text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoney(clientBillValue, orgBaseCurrency)}</span></div>
              <div className="flex items-center justify-between"><span className="text-[0.75rem] text-[var(--ink-muted)]">Paid</span><span className="text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoney(totalClientPaid, orgBaseCurrency)}</span></div>
              <div className="flex items-center justify-between"><span className="text-[0.75rem] text-[var(--ink-muted)]">{balanceLabel}</span><span className={`text-[0.8125rem] font-bold tabular-nums ${clientBalanceDue > 0 ? "text-red-600 dark:text-red-400" : "text-[var(--ink-muted)]"}`}>{balanceShown}</span></div>
            </div>
            <button type="button" onClick={() => setSegment("money")} className="mt-3 !px-0 text-left text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">View money</button>
          </div>
        ) : null}

        {/* Attention — desktop only. The mobile overview renders this same list
            in its own "Needs attention" block, so on a phone this was the
            second copy of identical nudges. */}
        {attentionItems.length > 0 ? (
          <div className="hidden dc-card p-4 lg:block">
            <p className="mb-3 text-[0.625rem] font-bold text-amber-600 dark:text-amber-400">Needs attention</p>
            <div className="space-y-2">
              {attentionItems.map((item) => (
                <button key={item.label} type="button" onClick={() => setActive(item.tab)} className="flex w-full items-start gap-2.5 rounded-lg bg-amber-500/8 px-3 py-2 text-left transition hover:bg-amber-500/12">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                  <div><p className="text-[0.75rem] font-semibold text-[var(--ink)]">{item.label}</p></div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Delivery — the handover record, shown once captured */}
        {hasDelivery ? (
          <div className="dc-card p-4">
            <p className="mb-3 text-[0.625rem] font-bold text-[var(--ink-muted)]">Delivery</p>
            <div className="space-y-2">
              {deliveryMethodLabel ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[0.71875rem] text-[var(--ink-muted)]">Method</span>
                  <span className="text-[0.78125rem] font-semibold text-[var(--ink)]">{deliveryMethodLabel}</span>
                </div>
              ) : null}
              {job.deliveredTo ? (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
                  <span className="text-[0.71875rem] text-[var(--ink-muted)]">Received by</span>
                  <span className="truncate text-[0.78125rem] font-semibold text-[var(--ink)]">{job.deliveredTo}</span>
                </div>
              ) : null}
              {deliveryDate ? (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
                  <span className="text-[0.71875rem] text-[var(--ink-muted)]">Date</span>
                  <span className="text-[0.78125rem] font-semibold text-[var(--ink)]">{deliveryDate}</span>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </aside>
      <div className="order-1 min-w-0 space-y-3 lg:order-2">

      {/* ── Segment nav — Work · Money · Photos · History ── */}
      {/* Underline tabs, as on the job list; Move account sits at the far end
          instead of floating on its own line under them. */}
      <div className="sticky top-0 z-20 -mx-4 flex items-center overflow-x-auto border-b border-[var(--line)] bg-[var(--bg)]/95 sm:gap-1 px-4 backdrop-blur-sm [scrollbar-width:none] lg:static lg:mx-0 lg:bg-transparent lg:px-0">
        {([
          { key: "work", label: "Work" },
          { key: "money", label: "Money" },
          ...(job.photos ? [{ key: "photos", label: "Photos" } as const] : []),
          // Before Assessment: its unread mark must show on the smallest phone.
          ...(showMessagesTab ? [{ key: "messages", label: "Messages" } as const] : []),
          { key: "history", label: "History" },
          ...(assessmentSlot ? [{ key: "assessment", label: staged ? "Warranty" : "Assessment" } as const] : []),
        ] as const).map((s) => (
          <button
            type="button"
            key={s.key}
            ref={segment === s.key ? showTab : undefined}
            onClick={() => setSegment(s.key)}
            className={`relative shrink-0 px-2 sm:px-3 py-2.5 text-[0.875rem] font-medium transition-colors ${
              segment === s.key
                ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            {s.label}
            {s.key === "photos" && job.photos?.length ? <span className="hidden text-[var(--ink-muted)] sm:inline">{` (${job.photos.length})`}</span> : null}
            {s.key === "messages" && unreadCount > 0 ? (
              <span className="ml-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[0.6875rem] font-bold text-white">
                {unreadCount}
              </span>
            ) : null}
          </button>
        ))}
        {moveSlot ? <div className="ml-auto hidden shrink-0 py-1.5 pl-2 lg:block">{moveSlot}</div> : null}
      </div>
      {/* On a phone the tab row has no room for it; it sits on its own line. */}
      {moveSlot ? <div className="flex justify-end lg:hidden">{moveSlot}</div> : null}

      {segment === "work" && tradeSlot ? tradeSlot : null}

      {/* Assessment report — folded in as its own tab instead of stacked below the page. */}
      {segment === "assessment" ? (
        <div className="space-y-3">{assessmentSlot}</div>
      ) : null}

      {segment === "photos" && job.photos ? (
        <div className={panelShellClass}>
          <PhotoUploader jobId={job.id} photos={job.photos} canAdd={canAddPhotos} canDelete={role === "ADMIN"} canManageVisibility={role === "ADMIN" || role === "OPS"} />
        </div>
      ) : null}

      {/* Reassign the job to another client account — an admin action, surfaced as
          a top-of-page action (rendered once, all breakpoints) rather than buried
          in the History tab. */}


      {/* Client portal thread, with the other client messages. */}
      {segment === "messages" && portalSlot ? (
        <div className="space-y-3">
          {portalSlot}
        </div>
      ) : null}

      {segment === "work" ? (
        <div className="space-y-4">
          <FoldSection always title={workTitle} open={openSections.includes("diagnosis")}>
          <form
            onSubmit={(event) => {
              // Keep entered values on success or validation errors. A React
              // form action resets uncontrolled selects to their initial default.
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              // "Save & advance" merges its target status in (new FormData
              // excludes the clicked button); plain Save moves nothing.
              const submitter = (event.nativeEvent as unknown as { submitter?: HTMLElement | null }).submitter;
              const advanceTo = submitter?.getAttribute("data-advance-to");
              if (advanceTo) formData.set("nextStatus", advanceTo);
              formData.set("jobId", job.id);
              formData.set("expectedUpdatedAt", expectedUpdatedAt);
              startDiagnosisTransition(async () => {
                const res = await updateJobAction(formData);
                if (res.error) {
                  toast.error(res.error);
                  return;
                }
                acceptFreshTimestamp(res);
                // Selection is now persisted — drop the live override so the
                // notes box re-derives from the refreshed job, not stale state.
                setAssignedSelect(null);
                if (advanceTo) {
                  // Moving status shares the completion-flow handling (modal,
                  // toasts) with the progress-bar buttons.
                  handleStatusUpdateResult(res, advanceTo as JobStatus);
                } else {
                  toast.success(`${workTitle} updated`);
                  setSavedSection("diagnosis");
                  router.refresh();
                }
              });
            }}
            className={`${panelShellClass} space-y-3 [&_*]:min-w-0`}
          >
            {canAssignJobs ? (
              <div className={softSectionClass}>
                <p className="text-xs font-semibold text-[var(--ink-muted)]">Assign {workerWord}</p>
                {technicians.length === 0 ? (
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">
                    No {staged ? tradeWords?.workers ?? "staff" : "technicians"} added yet. Use <span className="font-medium">One-Time External…</span> below, or add one in{" "}
                    {canFollow("/settings/users", { role, permissions }) ? <Link href="/settings/users" className="text-[var(--accent)] underline">Settings → Users</Link> : <span className="font-medium">Settings → Users</span>}.
                  </p>
                ) : null}
                {showOneTimeForm ? (
                  // Gated to "form is open" only. The old condition included
                  // oneTimeExternal, which forced the sentinel-valued select
                  // below onto every job that has a one-time record — so the
                  // default submitted value was "__one_time__", the server
                  // answered "Invalid assignee", and the whole save (notes,
                  // parts, everything) was discarded until the tech was
                  // re-picked by hand, several times.
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0 sm:col-span-2">
                      <div className="flex items-center gap-2">
                        <label htmlFor="assignedToId" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                          Assigned {workerWord}
                        </label>
                      </div>
                      <select
                        id="assignedToId"
                        name="assignedToId"
                        // Snapshotted when the one-time form was opened, so the
                        // form submits the technician actually in force while
                        // typing. The stale constant default made the select
                        // display and submit the "__one_time__" sentinel on
                        // any job with a one-time record, which the server
                        // rejected — losing notes and parts with it.
                        defaultValue={job.assignedTo?.id ?? (oneTimeExternal ? "__one_time_current__" : "")}
                        className={fieldClass}
                        onChange={(e) => {
                          setAssignedSelect(e.target.value);
                          if (e.target.value === "__one_time__") {
                            setShowOneTimeForm(true);
                          }
                        }}
                      >
                        <option value="">Unassigned</option>
                        {technicians
                          .filter((technician) => !isSoftwareJob || technician.role !== "TECHNICIAN_EXTERNAL")
                          .map((technician) => (
                            <option key={technician.id} value={technician.id}>
                              {technician.name} ({technician.role === "TECHNICIAN_EXTERNAL" ? "External" : "Internal"})
                            </option>
                          ))}
                        {oneTimeExternal ? (
                          <option value="__one_time_current__">One-time external: {oneTimeExternal.technicianName}</option>
                        ) : null}
                        <option value="__one_time__">One-Time External...</option>
                      </select>
                    </div>
                    <div className="min-w-0">
                      <p className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{staged ? "Who does the work" : "Repair path"}</p>
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)]">
                        <span className="font-medium">{derivedRepairPath}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="assignedToId" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                        Assigned {Worker}
                      </label>
                      <select
                        id="assignedToId"
                        name="assignedToId"
                        defaultValue={job.assignedTo?.id ?? ""}
                        className={fieldClass}
                        onChange={(e) => {
                          setAssignedSelect(e.target.value);
                          if (e.target.value === "__one_time__") {
                            setShowOneTimeForm(true);
                          }
                        }}
                      >
                        <option value="">Unassigned</option>
                        {technicians
                          .filter((technician) => !isSoftwareJob || technician.role !== "TECHNICIAN_EXTERNAL")
                          .map((technician) => (
                            <option key={technician.id} value={technician.id}>
                              {technician.name} ({technician.role === "TECHNICIAN_EXTERNAL" ? "External" : "Internal"})
                            </option>
                          ))}
                        <option value="__one_time__">One-Time External...</option>
                      </select>
                    </div>
                    <div className="min-w-0">
                      <p className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{staged ? "Who does the work" : "Repair path"}</p>
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)]">
                        <span className="font-medium">{derivedRepairPath}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {showInternalDiagnosis ? (
              <div className={canSeeBothDiagnoses && !displayInternalDiagnosis ? "hidden" : undefined}>
                {canSeeBothDiagnoses ? (
                  <label htmlFor="diagnosisNotes" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                    {staged ? "Internal notes" : "Internal diagnosis notes"}
                  </label>
                ) : null}
                <textarea
                  id="diagnosisNotes"
                  name="diagnosisNotes"
                  defaultValue={job.diagnosisNotes ?? ""}
                  placeholder={staged ? "Internal notes" : "Internal diagnosis notes"}
                  className={areaClass}
                />
              </div>
            ) : null}
            {showExternalDiagnosis ? (
              <div className={canSeeBothDiagnoses && !displayExternalDiagnosis ? "hidden" : undefined}>
                {canSeeBothDiagnoses ? (
                  <label htmlFor="externalDiagnosis" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                    {staged ? `${outsideWord}'s notes` : "Outside technician\u2019s diagnosis"}
                  </label>
                ) : null}
                <textarea
                  id="externalDiagnosis"
                  name="externalDiagnosis"
                  defaultValue={job.externalDiagnosis ?? ""}
                  placeholder={staged ? `${outsideWord}'s notes` : "Outside technician's diagnosis"}
                  className={areaClass}
                />
              </div>
            ) : null}
            <label htmlFor="partsNeeded" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
              {staged ? "Materials needed (notes only)" : "Parts needed (notes only)"}
            </label>
            <textarea
              id="partsNeeded"
              name="partsNeeded"
              defaultValue={job.partsNeeded ?? ""}
              placeholder={staged ? "Materials needed, notes only, does not affect stock" : "Parts needed — notes only, does not affect stock"}
              readOnly={isTerminal && !canAssignJobs}
              className={areaClass}
            />

            {!canSaveDiagnosis ? (
              <p className="text-xs text-[var(--ink-muted)]" data-testid="diagnosis-readonly-reason">
                Your role can read the diagnosis but not change it. A technician or an administrator saves it.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                disabled={(isTerminal && !canAssignJobs) || !canSaveDiagnosis || isDiagnosisPending}
                className="btn-premium-secondary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60"
              >
                Save
              </button>
              {diagnosisAdvanceTo ? (
                <button
                  type="submit"
                  data-advance-to={diagnosisAdvanceTo}
                  title={`Save diagnosis and move to ${prettyEnum(diagnosisAdvanceTo)}`}
                  disabled={(isTerminal && !canAssignJobs) || !canSaveDiagnosis || isDiagnosisPending}
                  className="btn-premium-secondary rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  Save & advance to {prettyEnum(diagnosisAdvanceTo)}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => router.back()}
                disabled={isDiagnosisPending}
                className="btn-premium-secondary rounded-lg px-4 py-2 text-sm disabled:opacity-60"
              >
                Cancel
              </button>
              {savedSection === "diagnosis" ? <p className="text-xs text-[var(--accent)]">Saved</p> : null}
            </div>
          </form>
          </FoldSection>

          {showOneTimeExternalPanel ? (
            <FoldSection always title={outsideWord} open={showOneTimeForm || openSections.includes("external")}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            formData.set("jobId", job.id);
            formData.set("expectedUpdatedAt", expectedUpdatedAt);
            startOneTimeExternalTransition(async () => {
              const res = await updateOneTimeExternalAssignmentAction(formData);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success(staged ? `One-time ${outsideWord.toLowerCase()} saved` : "One-time external technician saved");
              acceptFreshTimestamp(res);
              setSavedSection("oneTimeExternal");
              router.refresh();
            });
          }}
          className={`${panelShellClass} space-y-3 [&_*]:min-w-0`}
        >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--ink-muted)]">One-time external tech</p>
                <div className="shrink-0">
                  <select
                    name="outsourcingStatus"
                    defaultValue={oneTimeStatusOptions.some((o) => o.value === job.status) ? job.status : "PENDING_EXTERNAL_ASSIGNMENT"}
                    className={fieldClass}
                  >
                    {oneTimeStatusOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="f-technicianName" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{Worker} name *</label>
                  <input id="f-technicianName" name="technicianName" required defaultValue={oneTimeExternal?.technicianName ?? ""} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="f-phone" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Phone *</label>
                  <input id="f-phone" name="phone" required defaultValue={oneTimeExternal?.phone ?? ""} className={fieldClass} />
                </div>
                {canViewCosts ? (
                  <div>
                    <label htmlFor="f-agreedRepairCost" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{staged ? "Agreed cost" : "Agreed repair cost"}</label>
                    <input id="f-agreedRepairCost" name="agreedRepairCost" inputMode="decimal" defaultValue={oneTimeExternal?.agreedRepairCost ?? ""} className={fieldClass} />
                  </div>
                ) : null}
                <div>
                  <label htmlFor="f-assignedDate" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Date assigned *</label>
                  <input id="f-assignedDate" type="date" name="assignedDate" required defaultValue={dateInputValue(oneTimeExternal?.assignedAt ?? new Date())} className={fieldClass} />
                </div>
              </div>

              {/* Tracking fields for later in the job — collapsed so assigning is
                  just name, phone, cost, date. Native <details> keeps them in the
                  DOM so they still submit when closed. */}
              <details className="rounded-lg border border-[var(--line)]">
                <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold text-[var(--ink)]">
                  Parts, dates &amp; notes <span className="font-normal text-[var(--ink-muted)]">optional</span>
                </summary>
                <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="f-specialization" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Specialization</label>
                    <input id="f-specialization" name="specialization" defaultValue={oneTimeExternal?.specialization ?? ""} className={fieldClass} />
                  </div>
                  <div>
                    <label htmlFor="f-expectedReturnDate" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Expected return date</label>
                    <input id="f-expectedReturnDate" type="date" name="expectedReturnDate" defaultValue={dateInputValue(oneTimeExternal?.expectedReturnAt)} className={fieldClass} />
                  </div>
                  <div>
                    <label htmlFor="f-returnedDate" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Returned / handover date</label>
                    <input id="f-returnedDate" type="date" name="returnedDate" defaultValue={dateInputValue(oneTimeExternal?.returnedAt)} className={fieldClass} />
                  </div>
                  <div>
                    <label htmlFor="f-progressNotes" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Progress notes</label>
                    <input id="f-progressNotes" name="progressNotes" defaultValue={oneTimeExternal?.progressNotes ?? ""} className={fieldClass} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{canViewCosts ? "Parts involved / expected parts cost" : "Parts involved"}</label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input name="partsNotes" placeholder="Parts notes" defaultValue={oneTimeExternal?.partsNotes ?? ""} className={fieldClass} />
                      {canViewCosts ? (
                        <input
                          name="expectedPartsCost"
                          inputMode="decimal"
                          placeholder="Expected parts cost"
                          defaultValue={oneTimeExternal?.expectedPartsCost ?? ""}
                          className={fieldClass}
                        />
                      ) : null}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="f-instructions" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{staged ? "Notes and work instructions" : "Notes / diagnosis / work instructions"}</label>
                    <textarea id="f-instructions" name="instructions" defaultValue={oneTimeExternal?.instructions ?? ""} className={areaClass} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="f-finalOutcome" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Final outcome</label>
                    <textarea id="f-finalOutcome" name="finalOutcome" defaultValue={oneTimeExternal?.finalOutcome ?? ""} className={areaClass} />
                  </div>
                </div>
              </details>

              <div className="flex flex-wrap items-center gap-2">
                <SubmitButton bare disabled={isOneTimeExternalPending}
 className="btn-premium-secondary w-full rounded-lg px-3 py-1.5 text-[0.8125rem] disabled:opacity-60 sm:w-auto sm:py-2 sm:text-sm">
                  {oneTimeExternal ? "Update" : "Assign"}
                </SubmitButton>
                {oneTimeExternal && (
                  <button
                    type="button"
                    onClick={() => setShowOneTimeForm(false)}
                    disabled={isOneTimeExternalPending}
                    className="btn-premium-secondary w-full rounded-lg px-3 py-1.5 text-[0.8125rem] disabled:opacity-60 sm:w-auto sm:py-2 sm:text-sm"
                  >
                    Cancel
                  </button>
                )}
                {savedSection === "oneTimeExternal" ? <p className="text-xs text-[var(--accent)]">Saved</p> : null}
              </div>
            </form>
            </FoldSection>
          ) : null}
        </div>
      ) : null}

      {/* The slot is the sole child on purpose. A server-rendered element that
          arrives through the RSC stream is validated as a runtime array child,
          so giving it a sibling here makes React demand a key it cannot have.
          The other slots below follow the same single-child shape.
          It also sits outside the repair-log form: this panel submits its own
          forms, and a form cannot be nested inside another. */}
      {segment === "work" && partsSlot ? (
        <FoldSection always title={staged ? "Materials used" : "Parts used"} open={openSections.includes("parts")}><div className={panelShellClass}>{partsSlot}</div></FoldSection>
      ) : null}

      {segment === "work" ? (
        <FoldSection always title={staged ? "Work log" : "Repair log"} open={openSections.includes("repair")}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!canEditRepairLog) return;
            const formData = new FormData(event.currentTarget);
            formData.set("jobId", job.id);
            formData.set("expectedUpdatedAt", expectedUpdatedAt);
            startRepairTransition(async () => {
              const res = await updateJobAction(formData);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success(staged ? "Work log updated" : "Repair log updated");
              acceptFreshTimestamp(res);
              setSavedSection("repair");
              router.refresh();
            });
          }}
          className={`${panelShellClass} space-y-3 [&_*]:min-w-0`}
        >
          <div>
            <label htmlFor="f-workDone" className="mb-1.5 block text-xs font-semibold text-[var(--ink-muted)]">Work done</label>
            <textarea id="f-workDone" name="workDone" readOnly={!canEditRepairLog || (isTerminal && !canAssignJobs)} defaultValue={job.workDone ?? ""} className={areaClass} />
          </div>
          <div>
            <label htmlFor="partsReplaced" className="mb-1.5 block text-xs font-semibold text-[var(--ink-muted)]">{staged ? "Materials used (notes only)" : "Parts replaced (notes only)"}</label>
            <textarea id="partsReplaced" name="partsReplaced" readOnly={!canEditRepairLog || (isTerminal && !canAssignJobs)} defaultValue={job.partsReplaced ?? ""} className={areaClass} />
          </div>
          {canEditRepairLog ? (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button disabled={(isTerminal && !canAssignJobs) || isRepairPending} className="btn-premium-secondary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60">
              {isRepairPending ? "Saving…" : staged ? "Save work log" : "Save repair log"}
            </button>
            <button type="button" onClick={() => setActive("overview")} disabled={isRepairPending}
              className="px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)] transition active:opacity-60">
              Cancel
            </button>
            {savedSection === "repair" ? <p className="text-center text-xs text-[var(--accent)]">✓ Saved</p> : null}
          </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">Written by the {workerWord}. You can read it here.</p>
          )}
        </form>
        </FoldSection>
      ) : null}

      {segment === "money" && canViewFinancials ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            formData.set("jobId", job.id);
            formData.set("expectedUpdatedAt", expectedUpdatedAt);
            startFinancialTransition(async () => {
              const res = await updateJobAction(formData);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success("Financials updated");
              acceptFreshTimestamp(res);
              setSavedSection("financials");
              router.refresh();
            });
          }}
          className={`${panelShellClass} space-y-4 [&_*]:min-w-0`}
        >
          {/* ── Money summary board — figures on hairline dividers ──────── */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-[var(--line)] sm:grid-cols-3">
            {([
              { label: "Client bill",  value: formatMoney(clientBillValue, orgBaseCurrency),  tone: "text-[var(--accent-fg)]" },
              { label: "Amount paid",  value: formatMoney(totalClientPaid, orgBaseCurrency),  tone: "text-emerald-600" },
              { label: balanceLabel,  value: balanceShown, tone: clientBalanceDue > 0 ? "text-red-500" : "text-emerald-600" },
              ...(canViewCosts ? [
              { label: repairCostLabel, value: formatMoney(technicianCost, orgBaseCurrency),   tone: "text-[var(--ink)]" },
              { label: staged ? `${Worker} paid` : "Tech paid",    value: formatMoney(technicianPaid, orgBaseCurrency),   tone: "text-emerald-600" },
              { label: "Margin",       value: formatMoney(clientBillValue - technicianCost, orgBaseCurrency), tone: clientBillValue - technicianCost >= 0 ? "text-emerald-600" : "text-red-500" },
              ] : []),
            ] as { label: string; value: string; tone: string }[]).map(({ label, value, tone }) => (
              <div key={label} className="bg-[var(--panel)] px-3 py-2.5">
                <p className="text-[0.65625rem] font-semibold text-[var(--ink-muted)]">{label}</p>
                <p className={`mt-1 truncate text-[1.0625rem] font-bold tabular-nums ${tone}`}>{value}</p>
              </div>
            ))}
          </div>

          {/* ── Cash position bar ─────────────────────────────────────── */}
          {clientBillValue > 0 ? (
            <div className="rounded-xl bg-[var(--panel-strong)] p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Payment progress</p>
                <span className={`rounded-full px-2 py-0.5 text-[0.8125rem] font-semibold ${paymentStatus === "Paid" ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : paymentStatus === "Overpaid" ? "bg-blue-500/20 text-blue-700 dark:text-blue-400" : "bg-amber-400/20 text-amber-700"}`}>
                  {paymentStatus}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--panel)]">
                <div
                  className={`h-full rounded-full transition-[width] ${paymentStatus === "Paid" || paymentStatus === "Overpaid" ? "bg-emerald-500" : "bg-[var(--accent)]"}`}
                  style={{ width: `${Math.min(100, clientBillValue > 0 ? (totalClientPaid / clientBillValue) * 100 : 0)}%` }}
                />
              </div>
            </div>
          ) : null}

          {/* A cancelled trade job still asking for money: a manager clears
              the bill, as a manager's cancel does (lib/trades/cancel-credit). */}
          {staged && job.status === "CLOSED" && clientBalanceDue > 0 && ["ADMIN", "OPS", "MANAGER", "OPERATIONS_MANAGER"].includes(role) ? (
            // Not a form: this panel sits inside the job's own form.
            <div className="dc-card flex flex-wrap items-center justify-between gap-3 p-3">
              <p className="text-[0.8125rem] text-[var(--ink)]">
                This job is cancelled, but its bill still asks for {formatMoney(clientBalanceDue, orgBaseCurrency)}.
              </p>
              <button
                type="button"
                disabled={clearingBill}
                onClick={async () => {
                  setClearingBill(true);
                  const fd = new FormData();
                  fd.set("jobId", job.id);
                  const res = await clearCancelledBillAction(fd).catch(() => ({ ok: false, error: undefined }));
                  setClearingBill(false);
                  if (res.ok) toast.success("Bill cleared. What the client paid stays with them as credit.");
                  else toast.error(res.error ?? "The bill could not be cleared.");
                }}
                className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] hover:bg-[var(--panel-strong)] disabled:opacity-60"
              >
                {clearingBill ? "Clearing" : "Clear the bill"}
              </button>
            </div>
          ) : null}

          {/* ── Section 1: Billing Details ────────────────────────────── */}
          <div className="dc-card overflow-hidden">
            <div className="flex items-center gap-2 bg-[var(--panel-strong)] px-3 py-2.5">
              <p className="text-xs font-semibold text-[var(--ink)]">Billing</p>
            </div>
            <div className="space-y-3 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {canViewCosts ? <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">{repairCostLabel}</label>
                  <input
                    name="externalTechBill"
                    type="number"
                    step="0.01"
                    defaultValue={job.externalTechBill ?? undefined}
                    placeholder="0.00"
                    className={fieldClass}
                  />
                </div> : null}
                {canManageFinancials ? (
                  <div>
                    <label htmlFor="f-clientBill" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Client charge</label>
                    <input id="f-clientBill"
                      name="clientBill"
                      type="number"
                      step="0.01"
                      value={billInput}
                      onChange={(e) => setBillInput(e.target.value)}
                      placeholder="0.00"
                      className={fieldClass}
                    />
                  </div>
                ) : null}
              </div>
              {canManageFinancials && vatChoice ? (
                <CheckboxField
                  name="vatApplicable"
                  checked={vatInput}
                  onChange={setVatInput}
                  withHiddenFalse
                  label={staged ? "VAT applicable (18%, included in the client charge)" : "VAT applicable (18%)"}
                  className="flex items-center gap-2 text-sm text-[var(--ink)]"
                />
              ) : null}
              {canManageFinancials ? (
                <LineItemTotals
                  variant="card"
                  currency={orgBaseCurrency}
                  subtotal={liveBaseBeforeVat}
                  taxLabel="VAT (18%)"
                  taxAmount={liveVatAmount}
                  total={liveBill}
                />
              ) : null}
              {clientBillValue > 0 && technicianCost > 0 && clientBillValue < technicianCost ? (
                <p className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600">Warning: amount charged to client is lower than {workerWord} cost.</p>
              ) : null}
              <div className="space-y-2 pt-1">
                <SubmitButton bare disabled={isFinancialPending || (isTerminal && !canManageFinancials)}
 className="btn-premium-secondary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60">
                  {isFinancialPending ? "Saving…" : "Save billing"}
                </SubmitButton>
                <button
                  type="button"
                  onClick={() => setActive("overview")}
                  disabled={isFinancialPending}
                  className="px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)]"
                >
                  Cancel
                </button>
                {savedSection === "financials" ? <p className="text-center text-xs text-[var(--accent)]">✓ Saved</p> : null}
              </div>
            </div>
          </div>

          {/* ── Section 2: Client Payments ────────────────────────────── */}
          {canManageFinancials && typeof job.clientBill === "number" && job.clientBill > 0 ? (
            <div className="dc-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 bg-[var(--panel-strong)] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-[var(--ink)]">Payments</p>
                  <span className={`rounded-full px-2 py-0.5 text-[0.75rem] font-semibold ${paymentStatus === "Paid" ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : paymentStatus === "Overpaid" ? "bg-blue-500/20 text-blue-700 dark:text-blue-400" : "bg-amber-400/20 text-amber-700"}`}>
                    {paymentStatus}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!showAddPaymentForm ? (
                    <button type="button" onClick={() => setShowAddPaymentForm(true)} className="btn-premium-secondary rounded-lg px-2.5 py-1 text-xs">
                      + Pay
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="space-y-3 p-4">
                {showAddPaymentForm ? (
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 space-y-3">
                    <p className="text-sm font-semibold text-[var(--ink)]">Record payment</p>
                    {/* Use div + manual FormData to avoid nested <form> inside the outer financials form */}
                    <div data-form-fields="client-payment" className="space-y-2" ref={(el) => { if (el) (el as HTMLElement & { _payFormEl?: HTMLElement })._payFormEl = el; }}>
                      <div className="grid gap-2 grid-cols-1 lg:grid-cols-3">
                        <div>
                          <label htmlFor="f-amount" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Amount</label>
                          <input aria-label="Amount" id="f-amount" name="amount" inputMode="decimal" placeholder="0.00" className={fieldClass} required />
                        </div>
                        <div>
                          <label htmlFor="f-kind" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Payment type</label>
                          <select id="f-kind" name="kind" defaultValue={defaultPaymentKind} className={fieldClass}>
                            <option value="PAYMENT">Payment</option>
                            <option value="DEPOSIT">Deposit</option>
                            <option value="PARTIAL">Partial payment</option>
                            <option value="BALANCE">Balance payment</option>
                            {can.undoSales(permissionUser) ? <option value="REFUND">Refund</option> : null}
                            {can.changePrices(permissionUser) ? <option value="ADJUSTMENT">Adjustment</option> : null}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="f-method" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Method</label>
                          <select aria-label="Method" id="f-method" name="method" defaultValue="CASH" className={fieldClass}>
                            <option value="CASH">Cash</option>
                            <option value="MOBILE_MONEY">Mobile money</option>
                            <option value="CARD">Card</option>
                            <option value="BANK_TRANSFER">Bank transfer</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {/* Recorded in the org's base currency, so the rate is 1 */}
                        <input type="hidden" name="currency" value={orgBaseCurrency} />
                        <input type="hidden" name="exchangeRateToBase" value="1" />
                        <div>
                          <label htmlFor="f-reference" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Reference / receipt #</label>
                          <input aria-label="Reference" id="f-reference" name="reference" placeholder="Optional" className={fieldClass} />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="f-note" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Notes</label>
                        <textarea id="f-note" name="note" placeholder="Optional notes" className={`${fieldClass} min-h-[60px]`} />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                        <input type="checkbox" name="confirmOverpayment" value="true" /> Confirm overpayment / refund / adjustment is intentional
                      </label>
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={isFinancialPending}
                          className="btn-premium-secondary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60"
                          onClick={(e) => {
                            const container = (e.currentTarget as HTMLElement).closest('[data-form-fields="client-payment"]');
                            if (!container) return;
                            const fd = new FormData();
                            fd.set("jobId", job.id);
                            container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea").forEach((el) => {
                              if (el.name) {
                                if (el instanceof HTMLInputElement && el.type === "checkbox") {
                                  if (el.checked) fd.set(el.name, el.value);
                                } else {
                                  fd.set(el.name, el.value);
                                }
                              }
                            });
                            startFinancialTransition(async () => {
                              const res = await recordClientPaymentAction(fd);
                              if (res.error) { toast.error(res.error); return; }
                              toast.success("Payment recorded");
                              acceptFreshTimestamp(res);
                              setShowAddPaymentForm(false);
                              router.refresh();
                            });
                          }}
                        >Record payment</button>
                        <button type="button" onClick={() => setShowAddPaymentForm(false)} disabled={isFinancialPending}
                          className="px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)]">Cancel</button>
                      </div>
                    </div>
                  </div>
                ) : null}
                {/* Mobile: payment cards */}
                <div className="space-y-2 lg:hidden">
                  {(() => {
                    if (clientPayments.length === 0) {
                      return <p className="py-4 text-center text-sm text-[var(--ink-muted)]">No payments recorded yet.</p>;
                    }
                    const billAmount = typeof job.clientBill === "number" ? job.clientBill : 0;
                    const sorted = [...clientPayments].sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
                    let runningPaid = 0;
                    return sorted.map((payment) => {
                      runningPaid += payment.kind === "REFUND" ? -payment.amount : payment.amount;
                      const balance = billAmount - clientCredited - runningPaid;
                      return (
                        <div key={payment.id} className="rounded-xl bg-[var(--panel-strong)] p-3 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[var(--ink)]">{prettyEnum(payment.kind)} · {prettyEnum(payment.method)}</span>
                            <span className={`text-sm font-black tabular-nums ${payment.kind === "REFUND" ? "text-amber-600" : "text-emerald-600"}`}>
                              {payment.kind === "REFUND" ? "-" : "+"}{formatMoney(payment.amount, orgBaseCurrency)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[0.8125rem] text-[var(--ink-muted)]">
                            <span>{formatUtcDateTime(payment.receivedAt)}</span>
                            <span className={balance === 0 ? "text-emerald-600 font-semibold" : balance < 0 ? "text-blue-600 font-semibold" : "text-amber-600 font-semibold"}>
                              {balance === 0 ? "Fully paid ✓" : balance < 0 ? `${formatMoney(Math.abs(balance), orgBaseCurrency)} overpaid` : `${formatMoney(balance, orgBaseCurrency)} remaining`}
                            </span>
                          </div>
                          {(payment.reference || payment.note) ? (
                            <p className="text-[0.8125rem] text-[var(--ink-muted)]">{[payment.reference, payment.note].filter(Boolean).join(" · ")}</p>
                          ) : null}
                          {payment.docHref ? (
                            <a href={payment.docHref} target="_blank" rel="noreferrer" className="inline-block text-[0.8125rem] font-semibold text-[var(--accent)]">
                              {payment.kind === "REFUND" ? "Refund PDF" : "Receipt PDF"}
                            </a>
                          ) : null}
                        </div>
                      );
                    });
                  })()}
                </div>
                {/* Desktop: payment table */}
                <div className="hidden lg:block">
                  {(() => {
                    const billAmount = typeof job.clientBill === "number" ? job.clientBill : 0;
                    const sorted = [...clientPayments].sort(
                      (a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime(),
                    );
                    let runningPaid = 0;
                    const paymentRows = sorted.map((payment) => {
                      runningPaid += payment.kind === "REFUND" ? -payment.amount : payment.amount;
                      return { ...payment, balance: billAmount - clientCredited - runningPaid };
                    });
                    return (
                      <DataTable
                        frameless
                        dense
                        className="overflow-hidden rounded-lg border border-[var(--line)]"
                        rows={paymentRows}
                        getRowKey={(payment) => payment.id}
                        empty="No payments recorded yet."
                        columns={[
                          { key: "date", header: "Date", cell: (payment) => formatUtcDateTime(payment.receivedAt) },
                          { key: "type", header: "Type", cell: (payment) => prettyEnum(payment.kind) },
                          { key: "method", header: "Method", cell: (payment) => prettyEnum(payment.method) },
                          {
                            key: "amount",
                            header: "Amount",
                            className: "font-semibold tabular-nums",
                            cell: (payment) => <>{payment.kind === "REFUND" ? "-" : ""}{formatMoney(payment.amount, orgBaseCurrency)}</>,
                          },
                          {
                            key: "balance",
                            header: "Balance",
                            className: "font-semibold tabular-nums",
                            cell: ({ balance }) => (
                              <span className={balance < 0 ? "text-blue-600 dark:text-blue-400" : balance === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"}>
                                {balance < 0 ? `${formatMoney(Math.abs(balance), orgBaseCurrency)} over` : balance === 0 ? `${formatMoney(0, orgBaseCurrency)} ✓` : formatMoney(balance, orgBaseCurrency)}
                              </span>
                            ),
                          },
                          { key: "reference", header: "Reference", cell: (payment) => payment.reference ?? "-" },
                          { key: "notes", header: "Notes", cell: (payment) => payment.note ?? "-" },
                          { key: "recordedBy", header: "Recorded by", cell: (payment) => payment.createdBy?.name ?? "-" },
                          {
                            key: "document",
                            header: "Document",
                            cell: (payment) => payment.docHref ? (
                              <a href={payment.docHref} target="_blank" rel="noreferrer" className="font-semibold text-[var(--accent)] hover:underline">
                                {payment.kind === "REFUND" ? "Refund" : "Receipt"}
                              </a>
                            ) : "-",
                          },
                        ]}
                      />
                    );
                  })()}
                </div>
                {/* end desktop table */}
              </div>
            </div>
          ) : null}

          {/* Show unpaid indicator even when not managing financials */}
          {!canManageFinancials && typeof job.clientBill === "number" && job.clientBill > 0 ? (
            <div className={softSectionClass}>
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Client payment</p>
              <div className="flex items-center justify-between rounded-lg bg-[var(--panel-strong)] p-2">
                <p className="text-xs text-[var(--ink-muted)]">Amount: {formatMoney(clientBillValue, orgBaseCurrency)}</p>
                <span className={`rounded-full px-2 py-0.5 text-[0.8125rem] font-semibold ${job.clientPaid ? "bg-emerald-500 text-white" : "bg-amber-400/20 text-amber-700"}`}>
                  {job.clientPaid ? "Paid" : "Unpaid"}
                </span>
              </div>
            </div>
          ) : null}

          {/* ── Section 3: Technician Payouts ─────────────────────────── */}
          {hasPayoutControls ? (
            <div className="dc-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 bg-[var(--panel-strong)] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-[var(--ink)]">Tech payout</p>
                  <span className={`rounded-full px-2 py-0.5 text-[0.75rem] font-semibold ${technicianPayoutStatus === "Paid" ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : technicianPayoutStatus === "Overpaid" ? "bg-amber-400/20 text-amber-700" : technicianCost <= 0 ? "bg-[var(--panel-strong)] text-[var(--ink-muted)]" : "bg-[var(--accent)]/10 text-[var(--accent)]"}`}>
                    {technicianPayoutStatus}
                  </span>
                </div>
                {!showPayoutForm ? (
                  <button type="button" onClick={() => setShowPayoutForm(true)} className="btn-premium-secondary rounded-lg px-2.5 py-1 text-xs">
                    + Payout
                  </button>
                ) : null}
              </div>
              <div className="space-y-3 p-3">
                {technicianCost > 0 && technicianPaid > technicianCost ? (
                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-600">Warning: {workerWord} payout is higher than {workerWord} cost.</p>
                ) : null}
                {showPayoutForm ? (
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 space-y-3">
                    <p className="text-sm font-semibold text-[var(--ink)]">Record payout</p>
                    {/* Use div + manual FormData — avoids nested <form> inside the outer financials form */}
                    <div data-form-fields="tech-payout" className="space-y-2">
                      <div className="grid gap-2 grid-cols-1 lg:grid-cols-3">
                        <div>
                          <label htmlFor="f-payout_amount" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Amount</label>
                          <input id="f-payout_amount" name="payout_amount" inputMode="decimal" placeholder="0.00" className={fieldClass} />
                        </div>
                        <div>
                          <label htmlFor="f-payout_method" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Method</label>
                          <select id="f-payout_method" name="payout_method" defaultValue="CASH" className={fieldClass}>
                            <option value="CASH">Cash</option>
                            <option value="MOBILE_MONEY">Mobile money</option>
                            <option value="CARD">Card</option>
                            <option value="BANK_TRANSFER">Bank transfer</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="f-payout_reference" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Reference</label>
                          <input id="f-payout_reference" name="payout_reference" placeholder="Optional" className={fieldClass} />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="f-payout_note" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Notes</label>
                        <textarea id="f-payout_note" name="payout_note" placeholder="Optional notes" className={`${fieldClass} min-h-[60px]`} />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                        <input type="checkbox" name="payout_confirmOverpayment" value="true" /> Confirm payout higher than {workerWord} cost
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isFinancialPending}
                          className="btn-premium-secondary rounded-lg px-4 py-2 text-sm disabled:opacity-60"
                          onClick={(e) => {
                            const container = (e.currentTarget as HTMLElement).closest('[data-form-fields="tech-payout"]');
                            if (!container) return;
                            const fd = new FormData();
                            fd.set("jobId", job.id);
                            const get = (n: string) => (container.querySelector(`[name="${n}"]`) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null)?.value ?? "";
                            const chk = (n: string) => (container.querySelector(`[name="${n}"]`) as HTMLInputElement | null)?.checked ?? false;
                            fd.set("amount", get("payout_amount"));
                            fd.set("method", get("payout_method"));
                            fd.set("reference", get("payout_reference"));
                            fd.set("note", get("payout_note"));
                            if (chk("payout_confirmOverpayment")) fd.set("confirmOverpayment", "true");
                            startFinancialTransition(async () => {
                              const res = await recordTechnicianPayoutAction(fd);
                              if (res.error) { toast.error(res.error); return; }
                              toast.success(`${Worker} payout recorded`);
                              acceptFreshTimestamp(res);
                              setShowPayoutForm(false);
                              router.refresh();
                            });
                          }}
                        >Record payout</button>
                        <button type="button" onClick={() => setShowPayoutForm(false)} disabled={isFinancialPending} className="btn-premium-secondary rounded-lg px-4 py-2 text-sm">Cancel</button>
                      </div>
                    </div>
                  </div>
                ) : null}
                <DataTable
                  frameless
                  dense
                  className="overflow-hidden rounded-lg border border-[var(--line)]"
                  rows={technicianPayouts}
                  getRowKey={(payout) => payout.id}
                  empty={`No ${workerWord} payouts recorded yet.`}
                  columns={[
                    { key: "date", header: "Date", cell: (payout) => formatUtcDateTime(payout.paidAt) },
                    { key: "method", header: "Method", cell: (payout) => prettyEnum(payout.method) },
                    { key: "amount", header: "Amount", className: "font-semibold", cell: (payout) => formatMoney(payout.amount, orgBaseCurrency) },
                    { key: "reference", header: "Reference", cell: (payout) => payout.reference ?? "-" },
                    { key: "notes", header: "Notes", cell: (payout) => payout.note ?? "-" },
                    { key: "recordedBy", header: "Recorded by", cell: (payout) => payout.recordedBy?.name ?? "-" },
                  ]}
                />
              </div>
            </div>
          ) : null}
          {canViewCosts && !hasPayoutControls && job.repairPath === "EXTERNAL" ? (
            <div className={softSectionClass}>
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Tech payout</p>
            </div>
          ) : null}
        </form>
      ) : null}

      {segment === "money" && canViewJobDocuments ? (
        <div className={`${panelShellClass} space-y-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-sm font-semibold text-[var(--ink)]">Documents</p>
            <div className="flex flex-wrap gap-1.5">
              {showJobCardAction ? (
                <a href={`/api/jobs/${job.id}/job-card`} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
                  Job card PDF
                </a>
              ) : null}
              {showQuotationAction ? (
                <a href={`/api/jobs/${job.id}/quotation`} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
                  Quotation PDF
                </a>
              ) : null}
              {showInvoiceAction ? (
                <a href={`/api/jobs/${job.id}/invoice?download=1`} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
                  Download invoice
                </a>
              ) : null}
              {assessmentReportReady ? (
                <a href={`/api/jobs/${job.id}/assessment-pdf`} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
                  Assessment report PDF
                </a>
              ) : null}
              {canSendInvoiceDoc && job.client?.phone ? (
                <button type="button" disabled={isSendingInvoiceDoc} onClick={() => sendInvoiceFromMoney("whatsapp")} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60">
                  {isSendingInvoiceDoc ? "Sending…" : "WhatsApp invoice"}
                </button>
              ) : null}
              {canSendInvoiceDoc && job.client?.email ? (
                <button type="button" disabled={isSendingInvoiceDoc} onClick={() => sendInvoiceFromMoney("email")} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60">
                  {isSendingInvoiceDoc ? "Sending…" : "Email invoice"}
                </button>
              ) : null}
              {showDeliveryNoteAction ? (
                <button
                  type="button"
                  disabled={isGeneratingDeliveryNote}
                  onClick={() => {
                    startDeliveryNoteTransition(async () => {
                      const res = await generateJobDeliveryNoteAction(job.id);
                      if (!res.success) { toast.error(res.error ?? "Could not create delivery note"); return; }
                      toast.success(res.deliveryNoteNumber ? `Delivery note ${res.deliveryNoteNumber} created` : "Delivery note created");
                      router.refresh();
                    });
                  }}
                  className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {isGeneratingDeliveryNote ? "Creating…" : "Generate delivery note"}
                </button>
              ) : null}
            </div>
          </div>
          <JobDocumentTimeline entries={documentTimeline} baseCurrency={orgBaseCurrency} />
        </div>
      ) : null}

      {segment === "work" && ["ADMIN", "OPS", "FRONT_DESK"].includes(role) ? (
        <FoldSection always title="Client decision and updates" open={openSections.includes("client")}>
        <div className={`${panelShellClass} space-y-4`}>
          {canUpdateClientCommunication ? (
            <form
              onSubmit={(event) => {
                // Keep entered values on success or validation errors. A React
                // form action resets uncontrolled selects to their initial default.
                event.preventDefault();
                const formData = new FormData(event.currentTarget);
                formData.set("jobId", job.id);
                formData.set("expectedUpdatedAt", expectedUpdatedAt);
                startCommunicationTransition(async () => {
                  const res = await updateJobAction(formData);
                  if (res.error) { toast.error(res.error); return; }
                  toast.success("Workflow updated");
                  acceptFreshTimestamp(res);
                  setSavedSection("workflow");
                  router.refresh();
                });
              }}
              className={`space-y-3 ${softSectionClass} [&_*]:min-w-0`}
            >
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Approval & workflow</p>

              <div>
                <label htmlFor="f-communicationStatus" className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">Client decision</label>
                <select id="f-communicationStatus" name="communicationStatus" defaultValue={job.communicationStatus ?? "NONE"} className={fieldClass}>
                  <option value="NONE">No update yet</option>
                  <option value="AWAITING_RESPONSE">Awaiting response</option>
                  <option value="APPROVED">Approved</option>
                  <option value="DECLINED">Declined</option>
                </select>
              </div>

              <div>
                <label htmlFor="f-recommendationOption" className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">Recommendation</label>
                <select id="f-recommendationOption" name="recommendationOption" defaultValue={job.recommendationOption ?? ""} className={fieldClass}>
                  <option value="">Not set</option>
                  <option value="PROCEED_REPAIR">{staged ? "Go ahead with the work" : "Proceed with repair"}</option>
                  {staged ? null : <option value="REPLACE_DEVICE">Replace device</option>}
                  <option value="RETURN_UNREPAIRED">{staged ? "Do not go ahead" : "Return unrepaired"}</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">
                  Client communication note
                  {job.lastClientContactAt ? <span className="ml-2 text-[0.75rem] text-[var(--accent)]">Last: {formatUtcDateTime(job.lastClientContactAt)}</span> : null}
                </label>
                <textarea
                  name="clientConversationNote"
                  defaultValue={job.clientConversationNote ?? ""}
                  placeholder="What did the client say?"
                  className={areaClass}
                />
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <div>
                  <label htmlFor="f-workflowReason" className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">Workflow reason</label>
                  <select id="f-workflowReason" name="workflowReason" defaultValue={job.workflowReason ?? "NONE"} className={fieldClass}>
                    <option value="NONE">No specific reason</option>
                    <option value="CLIENT_APPROVED">{staged ? "Client approved, work going ahead" : "Client approved — repair proceeding"}</option>
                    <option value="CLIENT_APPROVED_PARTS_PENDING">{staged ? "Client approved, waiting for materials" : "Client approved — parts pending"}</option>
                    <option value="CLIENT_APPROVED_AWAITING_DEVICE">{staged ? `Client approved, waiting for the ${tradeWords?.item ?? "item"}` : "Client approved — awaiting device hand-in"}</option>
                    <option value="PARTS_PENDING">{staged ? "Waiting for materials" : "Parts pending"}</option>
                    <option value="SPECIALIST_ESCALATION">{staged ? "With an outside partner" : "Specialist escalation"}</option>
                    <option value="CLIENT_DECLINED">Client declined</option>
                    <option value="UNREPAIRABLE">{staged ? "Cannot be done" : "Unrepairable"}</option>
                    <option value="CUSTOMER_CANCELLED">Customer cancelled</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="f-repairTimeline" className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">ETA</label>
                  <input id="f-repairTimeline" name="repairTimeline" defaultValue={job.repairTimeline ?? ""} className={fieldClass} />
                </div>
              </div>

              <div>
                {/* This is not an internal note. The public tracking page
                    (/status/<job number>) and the customer portal both print it
                    under "Update from our team". It was labelled "Workflow note"
                    with the placeholder "Internal note…", which invited staff to
                    write things the customer was never meant to read. */}
                <label className="mb-1.5 block text-xs font-medium text-[var(--ink-muted)]">Note to the customer <span className="text-[var(--ink-muted)]/60">(optional)</span></label>
                <textarea
                  name="statusNote"
                  defaultValue={job.statusNote ?? ""}
                  className={areaClass}
                />
                <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">The customer sees this on their tracking page and in the portal.</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <SubmitButton bare disabled={isCommunicationPending}
 className="btn-premium-secondary rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60">
                  {isCommunicationPending ? "Saving…" : "Save Workflow"}
                </SubmitButton>
                <button type="button" onClick={() => setActive("overview")} disabled={isCommunicationPending}
                  className="px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)]">
                  Cancel
                </button>
                {savedSection === "workflow" ? <p className="text-center text-xs text-[var(--accent)]">✓ Saved</p> : null}
              </div>
            </form>
          ) : null}
        </div>
        </FoldSection>
      ) : null}

      {segment === "history" && ["ADMIN", "OPS", "FRONT_DESK"].includes(role) ? (
        <div className={panelShellClass}>
          <p className="mb-3 text-xs font-semibold text-[var(--ink-muted)]">Activity log</p>
          <AuditTimeline items={job.auditLogs} stages={tradeStages} currency={orgBaseCurrency} />
        </div>
      ) : null}

      {segment === "messages" && canSeeMessages ? (
        <MessagesTab
          jobId={job.id}
          clientPhone={job.client?.phone ?? null}
          clientEmail={job.client?.email ?? null}
          canSendQuote={canGenerateQuotation && quotationEligibleByStatus && !isIntake}
          canSendInvoice={canGenerateInvoice && invoiceEligibleByStatus && !isIntake}
          canSendJobCard={canGenerateJobCard && !isIntake}
          inbound={inboundMessages}
          outbound={outboundMessages}
        />
      ) : null}

      </div>
      </div>

      {statusActions.length > 0 && !isTerminal && !isIntake ? (
        <>
        <ConfirmDialog
          open={confirmClose}
          title="Close this job?"
          description={[
            staged ? "This will close the job as not going ahead. This action cannot be undone." : "This will mark the job as non-repairable or client-declined. This action cannot be undone.",
            // Closing moves no money: say what the client paid and what the
            // invoice still asks for, so staff refund or credit it themselves.
            // What closing does with the money (lib/trades/cancel-credit).
            staged && job.invoiceNumber && clientBalanceDue > 0
              ? ["ADMIN", "OPS", "MANAGER", "OPERATIONS_MANAGER"].includes(role)
                ? `Its invoice is credited, so the client is not asked for the ${formatMoney(clientBalanceDue, orgBaseCurrency)} still open.`
                : `Its invoice still asks for ${formatMoney(clientBalanceDue, orgBaseCurrency)} until a manager credits it.`
              : null,
            staged && totalClientPaid > 0 && ["ADMIN", "OPS", "MANAGER", "OPERATIONS_MANAGER"].includes(role) ? `The ${formatMoney(totalClientPaid, orgBaseCurrency)} the client paid stays with them as credit, to refund or use later. Nothing is refunded by itself.` : null,
          ].filter(Boolean).join(" ")}
          confirmLabel="Close job"
          variant="danger"
          onCancel={() => setConfirmClose(false)}
          onConfirm={() => {
            setConfirmClose(false);
            const formData = new FormData();
            formData.set("jobId", job.id);
            formData.set("expectedUpdatedAt", expectedUpdatedAt);
            formData.set("nextStatus", "CLOSED");
            formData.set("workflowReason", "UNREPAIRABLE");
            startStatusTransition(async () => {
              const res = await updateJobAction(formData);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success("Status updated");
              acceptFreshTimestamp(res);
              setSavedSection("status");
              router.refresh();
            });
          }}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            // new FormData(form) excludes the clicked submit button, but the
            // status buttons carry nextStatus as name/value — without merging
            // the submitter back in, the save runs with no move and the chain
            // never advances.
            const submitter = (event.nativeEvent as unknown as { submitter?: HTMLElement | null }).submitter;
            const submitName = submitter?.getAttribute("name");
            const submitValue = submitter?.getAttribute("value");
            if (submitName && submitValue) formData.set(submitName, submitValue);
            if (submitName === "nextStatus") withStage(formData, primaryStage);
            formData.set("jobId", job.id);
            formData.set("expectedUpdatedAt", expectedUpdatedAt);
            startStatusTransition(async () => {
              const nextStatus = formData.get("nextStatus");
              const res = await updateJobAction(formData);
              handleStatusUpdateResult(
                res,
                typeof nextStatus === "string" ? (nextStatus as JobStatus) : undefined,
              );
            });
          }}
          id={canHandOver ? "job-handover" : undefined}
          className={`${panelShellClass} flex flex-wrap gap-2 [&_*]:min-w-0 ${canHandOver ? "" : "hidden"}`}
        >
          {job.workflowReason && job.workflowReason !== "NONE" ? (
            <p className="w-full text-xs text-[var(--ink-muted)]">
              Current reason: {job.workflowReason.replaceAll("_", " ")}
              {job.statusNote ? ` | Note: ${job.statusNote}` : ""}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 w-full">
            {statusActions.filter((status) => status === primaryStatusAction).map((status) => (
              <button
                key={status}
                type={status === "CLOSED" ? "button" : "submit"}
                name={status === "CLOSED" ? undefined : "nextStatus"}
                value={status === "CLOSED" ? undefined : status}
                disabled={isStatusPending}
                onClick={status === "CLOSED" ? () => setConfirmClose(true) : undefined}
                className={
                  status === "CLOSED" || status !== primaryStatusAction
                    ? "rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-60"
                    : "rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[0.75rem] font-bold text-black shadow-md shadow-[var(--accent)]/20 transition active:scale-[0.98] disabled:opacity-60"
                }
              >
                {canHandOver ? handOverLabel : prettyEnum(status)}
              </button>
            ))}
          </div>
          {job.status === "READY_FOR_PICKUP" ? (
            <div className="w-full border-t border-[var(--line)] pt-3 mt-2">
              <p className="text-xs font-medium text-[var(--ink)] mb-2">Delivery (optional)</p>
              <div className="flex flex-wrap gap-2 items-center">
                <select aria-label="Delivery method"
                  name="deliveryMethod"
                  className="rounded-md border border-[var(--line)] px-2 py-1.5 text-sm bg-[var(--panel)]"
                >
                  <option value="">Method</option>
                  <option value="PICKUP">{tradeHasItem ? "Client collected" : "Released to client"}</option>
                  <option value="DELIVERY">We delivered</option>
                  <option value="COURIER">Courier</option>
                </select>
                <input
                  type="text"
                  name="deliveredTo"
                  placeholder="Received by (name)"
                  className="rounded-lg border border-[var(--line)] px-2 py-1.5 text-sm bg-[var(--panel)] flex-1 min-w-[120px]"
                />
              </div>
            </div>
          ) : null}
          {savedSection === "status" ? <p className="text-xs text-[var(--accent)]">Saved</p> : null}
        </form>
        </> ) : null}

      {/* With an action to take, a solid strip docked on the bottom menu (its
          lower edge tucked under the menu, which sits above it), read as part
          of the frame. Without one, only the ⋮ in the corner, so the page
          stays uncovered (AA3k). */}
      <div
        className={
          mobilePrimaryAction
            ? "mobile-job-action-bar fixed inset-x-0 bottom-[calc(var(--mobile-shell-bottom)-1rem)] z-30 border-t border-[var(--line)] bg-[var(--panel)] px-3 py-2 lg:hidden"
            : "mobile-job-action-bar pointer-events-none fixed bottom-[calc(var(--mobile-shell-bottom)+0.5rem)] right-3 z-30 lg:hidden"
        }
      >
        <div className={mobilePrimaryAction ? "mx-auto flex max-w-lg items-center gap-2" : "pointer-events-auto"}>
          {mobilePrimaryAction ? (
            mobilePrimaryAction.type === "link" ? (
              <a
                href={mobilePrimaryAction.href}
                target="_blank"
                rel="noreferrer"
                className="btn-premium-secondary flex-1 rounded-xl px-4 py-2.5 text-center text-sm font-bold"
              >
                {mobilePrimaryAction.label}
              </a>
            ) : mobilePrimaryAction.type === "handover" ? (
              <button type="button" onClick={scrollToHandover} className="btn-premium flex-1 rounded-xl px-4 py-2.5 text-sm font-bold">
                {mobilePrimaryAction.label}
              </button>
            ) : mobilePrimaryAction.type === "pay" ? (
              <button type="button" onClick={openPayment} className="btn-premium flex-1 rounded-xl px-4 py-2.5 text-sm font-bold">
                {mobilePrimaryAction.label}
              </button>
            ) : null
          ) : null}

          <div className="relative">
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ink-muted)] transition hover:border-[var(--accent)]/30 hover:text-[var(--ink)] ${mobilePrimaryAction ? "bg-[var(--panel-strong)]" : "border border-[var(--line)] bg-[var(--panel)] shadow-[0_4px_16px_rgba(0,0,0,0.14)]"}`}
              aria-label="More actions"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" />
              </svg>
            </button>
            {mobileMoreOpen ? (
              <>
              <div className="fixed inset-0 z-40" onClick={() => setMobileMoreOpen(false)} aria-hidden="true" />
              <div className="absolute bottom-14 right-0 z-50 w-52 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-[0_8px_40px_rgba(0,0,0,0.18)]">
                {otherMoveItems.map((move) => (
                  <button key={move.key} type="button" disabled={isStatusPending} onClick={() => { setMobileMoreOpen(false); move.run(); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)] disabled:opacity-60">
                    {move.label}
                  </button>
                ))}
                {otherMoveItems.length > 0 ? <div className="mx-3 my-1 border-t border-[var(--line)]" /> : null}
                {role !== "TECHNICIAN_EXTERNAL" ? (
                  <button type="button" onClick={() => { setMobileMoreOpen(false); router.push(`/jobs/${linkRef(job.jobNumber, job.id)}/edit`); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    Edit job
                  </button>
                ) : null}
                <div className="mx-3 my-1 border-t border-[var(--line)]" />
                <button type="button" onClick={() => { setMobileMoreOpen(false); setActive("diagnosis"); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  {workTitle}
                </button>
                <button type="button" onClick={() => { setMobileMoreOpen(false); setActive("repair"); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                  {staged ? "Work log" : "Repair log"}
                </button>
                {canViewFinancials ? (
                  <button type="button" onClick={() => { setMobileMoreOpen(false); setActive("financials"); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                    Financials
                  </button>
                ) : null}
                {canViewJobDocuments ? (
                  <button type="button" onClick={() => { setMobileMoreOpen(false); setActive("documents"); }} className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    Documents
                  </button>
                ) : null}
                {showJobCardAction || showQuotationAction || showInvoiceAction || assessmentReportReady ? (
                  <div className="mx-3 my-1 border-t border-[var(--line)]" />
                ) : null}
                {showJobCardAction ? (
                  <a href={`/api/jobs/${job.id}/job-card`} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    Print job card
                  </a>
                ) : null}
                {showQuotationAction ? (
                  <a href={`/api/jobs/${job.id}/quotation?download=1`} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    Download quotation
                  </a>
                ) : null}
                {showInvoiceAction ? (
                  <a href={`/api/jobs/${job.id}/invoice?download=1`} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
                    Download invoice
                  </a>
                ) : null}
                {assessmentReportReady ? (
                  <a href={`/api/jobs/${job.id}/assessment-pdf?download=1`} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>
                    Download report
                  </a>
                ) : null}
              </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <JobCompletionFlowModal
        open={completionFlowOpen}
        onClose={() => setCompletionFlowOpen(false)}
        jobId={job.id}
        jobNumber={job.jobNumber}
        clientName={job.client ? clientDisplayName(job.client) : null}
        clientPhone={job.client?.phone}
        clientBill={clientBillValue}
        balanceDue={clientBalanceDue}
        baseCurrency={orgBaseCurrency}
        initialInvoiceNumber={job.invoiceNumber}
        onOpenFinancials={() => setActive("financials")}
      />
    </div>
  );
}

// ── Status share button ───────────────────────────────────────────────────────

function StatusShareButton({ jobNumber, compact = false }: { jobNumber: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);

  function getUrl() {
    return `${window.location.origin}/status/${jobNumber}`;
  }

  function handleCopy() {
    const url = getUrl();
    // Use execCommand fallback directly — avoids Clipboard API permission
    // errors in iframes, WebViews, and non-HTTPS contexts.
    try {
      const el = document.createElement("textarea");
      el.value = url;
      el.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
      document.body.appendChild(el);
      el.focus();
      el.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(el);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        return;
      }
    } catch {
      // execCommand not available — try Clipboard API
    }
    // Clipboard API (modern browsers outside restricted contexts)
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(url).then(
        () => { setCopied(true); setTimeout(() => setCopied(false), 2000); },
      ).catch(() => { /* permission denied — silently ignore */ });
    }
  }

  function handleWhatsApp() {
    const url = getUrl();
    const text = `Hi! Here's the live status link for your repair job ${jobNumber}: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleCopy}
        title="Copy client status link"
        className="flex items-center gap-1 rounded-lg bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      >
        {copied ? (
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        ) : (
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
        )}
        {copied ? "Copied" : "Share"}
      </button>
    );
  }

  return (
    <details data-popup-menu className="relative">
      <summary className="btn-premium-secondary inline-flex cursor-pointer list-none items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] sm:py-2 sm:text-sm">
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
        <span>Share status</span>
      </summary>
      <div className="dc-card absolute left-0 z-20 mt-2 max-w-[calc(100vw-1rem)] w-52 overflow-hidden">
        <div className="p-3 space-y-2">
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Client status link</p>
          <p className="break-all rounded bg-[var(--panel-strong)] px-2 py-1.5 mono text-[0.75rem] text-[var(--ink-muted)]">
            /status/{jobNumber}
          </p>
          <button
            type="button"
            onClick={handleCopy}
            className="flex w-full items-center gap-2 rounded-lg bg-[var(--panel-strong)] px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--ink)] transition hover:bg-[var(--accent)]/10"
          >
            {copied ? (
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
            ) : (
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
            )}
            {copied ? "Copied!" : "Copy link"}
          </button>
          <button
            type="button"
            onClick={handleWhatsApp}
            className="flex w-full items-center gap-2 rounded-lg bg-[var(--panel-strong)] px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--ink)] transition hover:bg-emerald-500/10"
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-emerald-500"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
            Send by WhatsApp
          </button>
        </div>
      </div>
    </details>
  );
}
