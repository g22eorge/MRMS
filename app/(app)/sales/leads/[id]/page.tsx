// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
import { leadScore, leadTemperature } from "@/lib/leads/score";
export const dynamic = "force-dynamic";

import { linkRef, shortId } from "@/lib/routing/short-ref";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { LeadStatus } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { formatEATDate, formatEATDateTime, eatDateKey } from "@/lib/date-eat";
import { formatMoney } from "@/lib/currency";
import { Button, buttonClasses } from "@/components/ui/Button";
import { DisclosureProvider, DisclosureTrigger, DisclosurePanel, DisclosureClose } from "@/components/shared/DisclosureRegion";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { DataTable } from "@/components/ui/DataTable";
import { LEAD_SOURCE_LABEL } from "@/lib/campaigns/audience-rules";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { updateLeadStatus, addLeadActivity, updateLeadDetails, convertLeadToClient } from "../../actions";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { leadAssigneeWhere } from "@/lib/leads/assignees";
import { branchWhere } from "@/lib/branches/scope";
import { flash } from "@/lib/flash";
import { readFailed } from "@/lib/read-failed";
const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal sent",
  WON: "Won",
  LOST: "Lost",
  STALE: "Stale",
};

const LEAD_STATUS_TONES: Record<string, BadgeTone> = {
  NEW:           "info",
  CONTACTED:     "purple",
  QUALIFIED:     "warning",
  PROPOSAL_SENT: "orange",
  WON:           "success",
  LOST:          "danger",
  STALE:         "neutral",
};

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  CALL: "Call",
  NOTE: "Note",
  EMAIL: "Email",
  MEETING: "Meeting",
  STATUS_CHANGE: "Stage changed",
};

const QUOTATION_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
};

type SearchParams = {
  statusError?: string;
  activityError?: string;
  editError?: string;
};

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id: ref } = await params;
  const filters = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "SALES");
  const id = await recordId("lead", ref, orgId);

  if (!can.createLeads(user) && !can.viewAllSales(user)) {
    redirect("/dashboard");
  }

  // A lead of another branch is "not found", like one of another business.
  const lead = await prisma.lead.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    include: {
      assignedTo: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      client: { select: { id: true, fullName: true } },
      activities: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
      quotations: {
        where: branchWhere(user),
        select: { id: true, quoteNumber: true, status: true, totalAmount: true, currency: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  }).catch(readFailed("(app)/sales/leads/[id]/page.tsx", null));

  if (!lead) notFound();
  if (!can.viewAllSales(user) && lead.assignedToId !== user.id && lead.createdById !== user.id) redirect("/sales");

  const canEdit = can.createLeads(user);
  const currency = org.baseCurrency;

  const orgUsers = can.viewAllSales(user)
    ? await prisma.user.findMany({
        where: leadAssigneeWhere(orgId),
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }).catch(readFailed("(app)/sales/leads/[id]/page.tsx", []))
    : [];

  async function updateStatusAction(formData: FormData) {
    "use server";
    const status = String(formData.get("status") ?? "") as LeadStatus;
    const note = String(formData.get("note") ?? "") || undefined;
    const lostReason = String(formData.get("lostReason") ?? "") || undefined;
    const validStatuses: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT", "WON", "LOST", "STALE"];
    if (!validStatuses.includes(status)) {
      redirect(`/sales/leads/${shortId(id)}?statusError=${encodeURIComponent("Invalid status")}`);
    }
    try {
      await updateLeadStatus(id, status, note, lostReason);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update status";
      redirect(`/sales/leads/${shortId(id)}?statusError=${encodeURIComponent(msg)}`);
    }
  }

  async function convertLeadAction() {
    "use server";
    try {
      const { clientId } = await convertLeadToClient(id);
      redirect(`/clients/${shortId(clientId)}`);
    } catch (e) {
      // NEXT_REDIRECT (from the success redirect above) must propagate.
      if (e instanceof Error && "digest" in e) throw e;
      const msg = e instanceof Error ? e.message : "Failed to convert lead";
      redirect(`/sales/leads/${shortId(id)}?statusError=${encodeURIComponent(msg)}`);
    }
  }

  async function updateLeadDetailsAction(formData: FormData) {
    "use server";
    let outOfReach = false;
    try {
      ({ movedOutOfReach: outOfReach } = await updateLeadDetails(id, {
        fullName: String(formData.get("fullName") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        email: String(formData.get("email") ?? ""),
        organization: String(formData.get("organization") ?? ""),
        interest: String(formData.get("interest") ?? ""),
        source: String(formData.get("source") ?? ""),
        notes: String(formData.get("notes") ?? ""),
        estimatedValue: Number(formData.get("estimatedValue") || 0) || undefined,
        followUpAt: String(formData.get("followUpAt") ?? ""),
        assignedToId: String(formData.get("assignedToId") ?? "") || undefined,
      }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update lead";
      redirect(`/sales/leads/${shortId(id)}?editError=${encodeURIComponent(msg)}`);
    }
    // Given to someone on another branch: someone limited to this branch can
    // no longer open it (finding 87).
    if (outOfReach) {
      redirect(flash("/sales?tab=leads", "Lead saved and moved to the new owner's branch"));
    }
    redirect(`/sales/leads/${shortId(id)}`);
  }

  async function addActivityAction(formData: FormData) {
    "use server";
    const type = String(formData.get("type") ?? "NOTE");
    const note = String(formData.get("note") ?? "");
    if (!note.trim()) {
      redirect(`/sales/leads/${shortId(id)}?activityError=${encodeURIComponent("Note is required")}`);
    }
    try {
      await addLeadActivity(id, { type, note });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to add activity";
      redirect(`/sales/leads/${shortId(id)}?activityError=${encodeURIComponent(msg)}`);
    }
    redirect(`/sales/leads/${shortId(id)}`);
  }

  const isTerminal = ["WON", "LOST", "STALE"].includes(lead.status);
  const isOverdue = lead.followUpAt != null && lead.followUpAt <= new Date() && !isTerminal;
  const quotedTotal = lead.quotations.reduce((sum, q) => sum + q.totalAmount, 0);
  const LOST_REASONS = ["Price too high", "Chose competitor", "No budget", "Bad timing", "Unreachable", "Other"];

  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const errorBox = "mb-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400";

  // The next step for an open lead is a quotation, so it is the filled button.
  const newQuotationHref = `/sales/quotations/new?leadId=${lead.id}`;
  const canQuote = can.createQuotations(user);

  return (
    <DisclosureProvider defaultOpen={Boolean(filters.editError)}>
    <div className="space-y-4 pb-24 lg:pb-8">
      <RecordAddress kind="lead" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/sales"
        title={lead.fullName}
        status={{ label: LEAD_STATUS_LABELS[lead.status], tone: toneFor(LEAD_STATUS_TONES, lead.status) }}
        primary={
          canQuote && !isTerminal ? <Button href={newQuotationHref} size="sm">New quotation</Button> : null
        }
        secondary={
          <>
            {canQuote && isTerminal ? (
              <Button href={newQuotationHref} variant="secondary" size="sm">New quotation</Button>
            ) : null}
            {canEdit ? (
              <DisclosureTrigger
                className={buttonClasses("secondary", "sm")}
                openClassName={buttonClasses("ghost", "sm")}
                label="Edit"
                openLabel="Close"
              />
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* ── Stage update ── */}
          {canEdit ? (
            <section className={cardClass}>
              <div className={cardHeadClass}>Stage</div>
              <form action={updateStatusAction} className="lead-stage-form p-4">
                {filters.statusError ? <p className={errorBox}>{filters.statusError}</p> : null}
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block w-full md:w-[170px]">
                    <span className={labelClass}>Stage</span>
                    <select name="status" defaultValue={lead.status} className={field}>
                      {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((s) => (
                        <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block w-full md:w-auto md:min-w-[12rem] md:flex-1">
                    <span className={labelClass}>Note</span>
                    <input name="note" className={field} />
                  </label>
                  <label className="lead-lost-reason block w-full md:w-[190px]">
                    <span className={labelClass}>Why it was lost</span>
                    <select name="lostReason" defaultValue={lead.lostReason ?? ""} className={field}>
                      <option value="">No reason given</option>
                      {LOST_REASONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <SubmitButton variant="secondary" size="sm">Save stage</SubmitButton>
                </div>
              </form>
            </section>
          ) : null}

          {/* ── Customer conversion ── */}
          {lead.client ? (
            <section className={cardClass}>
              <div className={cardHeadClass}>Customer</div>
              <div className="p-4 text-[0.8125rem] text-[var(--ink-muted)]">
                This lead is now a customer:{" "}
                <Link href={`/clients/${shortId(lead.client.id)}`} className="font-semibold text-[var(--accent)] hover:underline">
                  {lead.client.fullName}
                </Link>
              </div>
            </section>
          ) : lead.status === "WON" && canEdit ? (
            <section className={cardClass}>
              <div className={cardHeadClass}>Customer</div>
              <form action={convertLeadAction} className="space-y-3 p-4">
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                  Won. Create the customer from this lead.
                </p>
                <SubmitButton size="sm">Convert to customer</SubmitButton>
              </form>
            </section>
          ) : null}

          {/* ── Edit details (opened from the action bar) ── */}
          {canEdit ? (
            <DisclosurePanel>
            <section className={cardClass}>
              <div className={cardHeadClass}>Edit lead</div>
              <form action={updateLeadDetailsAction} className="p-4">
                {filters.editError ? <p className={errorBox}>{filters.editError}</p> : null}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="block">
                    <span className={labelClass}>Full name <span aria-hidden="true">*</span></span>
                    <input name="fullName" required defaultValue={lead.fullName} className={field} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Phone <span aria-hidden="true">*</span></span>
                    <input name="phone" required defaultValue={lead.phone} className={field} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Email</span>
                    <input name="email" type="email" defaultValue={lead.email ?? ""} className={field} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Company or organisation</span>
                    <input name="organization" defaultValue={lead.organization ?? ""} className={field} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>How they found us</span>
                    <select name="source" defaultValue={lead.source} className={field}>
                      <option value="WALK_IN">Walk-in</option>
                      <option value="REFERRAL">Referral</option>
                      <option value="PHONE">Phone</option>
                      <option value="SOCIAL_MEDIA">Social media</option>
                      <option value="WEBSITE">Website</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelClass}>What it could be worth ({currency})</span>
                    <input name="estimatedValue" type="number" min="0" step="1" defaultValue={lead.estimatedValue ?? ""} className={field} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Follow up on</span>
                    <input name="followUpAt" type="date" defaultValue={lead.followUpAt ? eatDateKey(lead.followUpAt) : ""} className={field} />
                  </label>
                  {orgUsers.length > 0 ? (
                    <label className="block">
                      <span className={labelClass}>Who follows up</span>
                      <select name="assignedToId" defaultValue={lead.assignedToId ?? ""} className={field}>
                        <option value="">Nobody yet</option>
                        {orgUsers.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <label className="block">
                    <span className={labelClass}>What they want</span>
                    <input name="interest" defaultValue={lead.interest ?? ""} className={field} />
                  </label>
                  <label className="block sm:col-span-2 lg:col-span-3">
                    <span className={labelClass}>Notes</span>
                    <textarea name="notes" rows={2} defaultValue={lead.notes ?? ""} className={field} />
                  </label>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <SubmitButton size="sm" className="px-4 font-semibold">Save lead</SubmitButton>
                  <DisclosureClose className={buttonClasses("secondary", "sm")}>Cancel</DisclosureClose>
                </div>
              </form>
            </section>
            </DisclosurePanel>
          ) : null}

          {/* ── What they want / notes ── */}
          {lead.interest || lead.notes ? (
            <section className={cardClass}>
              <div className={cardHeadClass}>About this lead</div>
              <dl className="space-y-3 p-4 text-[0.8125rem]">
                {lead.interest ? (
                  <div>
                    <dt className="text-[0.75rem] font-medium text-[var(--ink-muted)]">What they want</dt>
                    <dd className="mt-0.5 text-[var(--ink)] [overflow-wrap:anywhere]">{lead.interest}</dd>
                  </div>
                ) : null}
                {lead.notes ? (
                  <div>
                    <dt className="text-[0.75rem] font-medium text-[var(--ink-muted)]">Notes</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-[var(--ink)] [overflow-wrap:anywhere]">{lead.notes}</dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ) : null}

          {/* ── Activity ── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Activity</div>

            {canEdit ? (
              <form action={addActivityAction} className="border-b border-[var(--line)] p-4">
                {filters.activityError ? <p className={errorBox}>{filters.activityError}</p> : null}
                <div className="grid items-end gap-3 md:grid-cols-[160px_minmax(0,1fr)_auto]">
                  <label className="block">
                    <span className={labelClass}>What happened</span>
                    <select name="type" className={field}>
                      <option value="NOTE">Note</option>
                      <option value="CALL">Call</option>
                      <option value="EMAIL">Email</option>
                      <option value="MEETING">Meeting</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelClass}>Note <span aria-hidden="true">*</span></span>
                    <input name="note" required className={field} />
                  </label>
                  <SubmitButton variant="secondary" size="sm">Add note</SubmitButton>
                </div>
              </form>
            ) : null}

            <DataTable
              frameless
              dense
              rows={lead.activities}
              getRowKey={(activity) => activity.id}
              empty="Nothing has been noted yet."
              columns={[
                {
                  key: "when",
                  header: "When",
                  className: "whitespace-nowrap text-[var(--ink-muted)]",
                  cell: (activity) => formatEATDateTime(activity.createdAt),
                },
                {
                  key: "type",
                  header: "What happened",
                  className: "whitespace-nowrap font-medium text-[var(--ink)]",
                  cell: (activity) => ACTIVITY_TYPE_LABELS[activity.type] ?? activity.type,
                },
                {
                  key: "note",
                  header: "Note",
                  className: "[overflow-wrap:anywhere]",
                  cell: (activity) => activity.note || <span className="opacity-30">—</span>,
                },
                {
                  key: "user",
                  header: "By",
                  className: "whitespace-nowrap text-[var(--ink-muted)]",
                  cell: (activity) => activity.user.name,
                },
              ]}
              renderMobileCard={(activity) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[0.875rem] font-semibold text-[var(--ink)]">{ACTIVITY_TYPE_LABELS[activity.type] ?? activity.type}</p>
                    <p className="shrink-0 text-[0.75rem] text-[var(--ink-muted)]">{formatEATDateTime(activity.createdAt)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {activity.note ? `${activity.note}, ` : ""}by {activity.user.name}
                  </p>
                </div>
              )}
            />
          </section>
        </div>

        {/* ── Summary rail ── */}
        <div className="order-first min-w-0 lg:sticky lg:top-4 lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Worth", value: lead.estimatedValue != null ? formatMoney(lead.estimatedValue, currency) : "—" }}
            rows={[
              { label: "Quoted so far", value: quotedTotal > 0 ? formatMoney(quotedTotal, currency) : "—" },
              {
                label: "Follow up on",
                value: (
                  <span className={isOverdue ? "text-amber-600 dark:text-amber-400" : undefined}>
                    {lead.followUpAt ? formatEATDate(lead.followUpAt) : "No date set"}{isOverdue ? ", overdue" : ""}
                  </span>
                ),
              },
              ...(isTerminal
                ? []
                : [{
                    label: "Interest",
                    value: leadTemperature(leadScore({ status: lead.status, estimatedValue: lead.estimatedValue, lastTouchAt: lead.activities[0]?.createdAt ?? lead.createdAt, followUpAt: lead.followUpAt }, new Date())),
                  }]),
              { label: "Looked after by", value: lead.assignedTo?.name ?? "Nobody yet" },
              { label: "Where they came from", value: LEAD_SOURCE_LABEL[lead.source] ?? lead.source },
              ...(lead.status === "LOST" && lead.lostReason ? [{ label: "Why it was lost", value: lead.lostReason }] : []),
              ...(lead.client ? [{ label: "Customer", value: lead.client.fullName }] : []),
              ...(lead.campaignOptOutAt ? [{ label: "Offers", value: `Asked to stop, ${formatEATDate(lead.campaignOptOutAt)}` }] : []),
              { label: "Notes and calls", value: lead.activities.length },
              { label: "Added", value: `${formatEATDate(lead.createdAt)}${lead.createdBy?.name ? ` by ${lead.createdBy.name}` : ""}` },
            ]}
            party={{ title: "Contact", name: lead.fullName, org: lead.organization, phone: lead.phone, lines: [lead.email] }}
            related={lead.quotations.map((q) => ({
              label: q.quoteNumber,
              href: `/documents/quotations/${linkRef(q.quoteNumber, q.id)}`,
              sub: `${formatMoney(q.totalAmount, q.currency)}, ${QUOTATION_STATUS_LABELS[q.status] ?? q.status}`,
            }))}
          />
        </div>
      </div>
    </div>
    </DisclosureProvider>
  );
}
