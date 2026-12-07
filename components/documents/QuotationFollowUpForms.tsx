import {
  expireStaleQuotationDraftsAction,
  sendQuoteFollowUpAction,
  sendQuoteFollowUpsBulkAction,
} from "@/app/(app)/documents/quotations/followup-actions";
import { plural } from "@/lib/plural";

type FollowUpContext = {
  returnTo: string;
  /** The branch the list shows (ADR-012): the action acts on it and returns to it. */
  branch?: string;
};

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
 * "Follow up all": it reaches sent quotations and repair jobs still waiting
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
  return (
    <form action={sendQuoteFollowUpsBulkAction} className="inline-flex">
      <input type="hidden" name="returnTo" value={context.returnTo} />
      {context.branch ? <input type="hidden" name="branch" value={context.branch} /> : null}
      <button
        type="submit"
        className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[12px] font-bold text-sky-800 transition hover:bg-sky-500/20 dark:text-sky-300"
      >
        Follow up all awaiting ({what})
      </button>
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
  return (
    <form action={expireStaleQuotationDraftsAction} className="inline-flex">
      <input type="hidden" name="returnTo" value={context.returnTo} />
      {context.branch ? <input type="hidden" name="branch" value={context.branch} /> : null}
      <button
        type="submit"
        className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[12px] font-bold text-amber-800 transition hover:bg-amber-500/20 dark:text-amber-300"
      >
        Expire stale drafts ({count})
      </button>
    </form>
  );
}
