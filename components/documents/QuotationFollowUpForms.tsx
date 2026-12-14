import {
  expireStaleQuotationDraftsAction,
  sendQuoteFollowUpAction,
  sendQuoteFollowUpsBulkAction,
} from "@/app/(app)/documents/quotations/followup-actions";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { DEFAULT_DRAFT_STALE_DAYS } from "@/lib/commercial/quote-followups";
import { plural } from "@/lib/plural";

type FollowUpContext = {
  returnTo: string;
  /** The branch the list shows (ADR-012): the action acts on it and returns to it. */
  branch?: string;
};

/** A row of the list's menu, as MenuActionButton draws one. */
const menuItem = "flex w-full items-center px-4 py-2.5 text-left text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]";

export function QuoteFollowUpButton({
  jobId,
  quotationId,
  context,
  compact = false,
}: {
  jobId?: string;
  quotationId?: string;
  context: FollowUpContext;
  compact?: boolean;
}) {
  return (
    <form action={sendQuoteFollowUpAction}>
      {jobId ? <input type="hidden" name="jobId" value={jobId} /> : null}
      {quotationId ? <input type="hidden" name="quotationId" value={quotationId} /> : null}
      <input type="hidden" name="returnTo" value={context.returnTo} />
      {context.branch ? <input type="hidden" name="branch" value={context.branch} /> : null}
      <button
        type="submit"
        className={
          compact
            ? "rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[12px] font-bold text-sky-800 dark:text-sky-300"
            : "rounded-lg bg-sky-600 px-3 py-1.5 text-[12px] font-bold text-white"
        }
      >
        Send follow-up
      </button>
    </form>
  );
}

/**
 * Follows up everything waiting: it reaches sent quotations and repair jobs still waiting
 * for the customer's yes or no, so the label names both counts.
 */
export function QuoteFollowUpBulkButton({
  quotations,
  jobs,
  context,
}: {
  quotations: number;
  jobs: number;
  context: FollowUpContext;
}) {
  const what = [
    quotations > 0 ? plural(quotations, "quotation") : null,
    jobs > 0 ? plural(jobs, "job") : null,
  ].filter(Boolean).join(" and ");
  const one = quotations + jobs === 1;
  return (
    <form action={sendQuoteFollowUpsBulkAction}>
      <input type="hidden" name="returnTo" value={context.returnTo} />
      {context.branch ? <input type="hidden" name="branch" value={context.branch} /> : null}
      <ConfirmSubmitButton
        message={`Send a reminder for ${what} to the ${one ? "customer" : "customers"} now? It goes by WhatsApp or email.`}
        confirmLabel={one ? "Send reminder" : "Send reminders"}
        className={menuItem}
      >
        Follow up {what}
      </ConfirmSubmitButton>
    </form>
  );
}

export function ExpireStaleDraftsButton({
  count,
  context,
}: {
  count: number;
  context: FollowUpContext;
}) {
  const drafts = plural(count, "old draft");
  return (
    <form action={expireStaleQuotationDraftsAction}>
      <input type="hidden" name="returnTo" value={context.returnTo} />
      {context.branch ? <input type="hidden" name="branch" value={context.branch} /> : null}
      <ConfirmSubmitButton
        message={`Mark ${drafts} as expired? Old means past the valid date, or created ${DEFAULT_DRAFT_STALE_DAYS} or more days ago.`}
        confirmLabel="Mark as expired"
        className={menuItem}
      >
        Expire {drafts}
      </ConfirmSubmitButton>
    </form>
  );
}
