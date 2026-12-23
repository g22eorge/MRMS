import { tradeLook } from "@/lib/trades/look";
import { TradeIcon } from "@/components/trades/TradeIcon";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { statusPassCookieName, statusPassIsValid, statusPathFor } from "@/lib/public-status-access";
import { unlockJobStatus } from "@/lib/public-status-unlock";
import type { Metadata } from "next";
import { clientTabTitle } from "@/lib/client-tab-title";
import { formatEATMediumDate } from "@/lib/date-eat";
import { CountWhenShown } from "@/components/public/VisitorCount";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { portalStatusLabel } from "@/lib/portal/status-label";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { clientStageSteps, clientStatusLabel, clientWordsFor } from "@/lib/trades/client-words";
import { pastEstimate } from "@/lib/jobs/estimate";
import { approvalStepFor } from "@/lib/trades/approval-step";
import { approvingStageKeys } from "@/lib/trades/stage-tools";
import { approveStageFromStatusLink } from "@/lib/trades/client-approval";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { formatMoney, normalizeCurrency } from "@/lib/currency";

export const dynamic = "force-dynamic";

// ── Status display config ─────────────────────────────────────────────────────

const STATUS_STEPS = [
  { key: "RECEIVED",          label: "Received",          desc: "We have your device and it's in the queue." },
  { key: "DIAGNOSING",        label: portalStatusLabel("DIAGNOSING"),         desc: "Our technician is assessing the fault." },
  { key: "AWAITING_APPROVAL", label: portalStatusLabel("AWAITING_APPROVAL"),  desc: "We've sent you a quote — please approve to proceed." },
  { key: "IN_REPAIR",         label: portalStatusLabel("IN_REPAIR"),          desc: "Repair work is underway." },
  { key: "READY_FOR_PICKUP",  label: portalStatusLabel("READY_FOR_PICKUP"),   desc: "Your device is repaired and ready to collect." },
  { key: "COMPLETED",         label: "Completed",          desc: "Job complete. Thank you for your business." },
] as const;

// Statuses that map to a step above for progress display
const STATUS_STEP_INDEX: Record<string, number> = {
  RECEIVED: 0,
  DIAGNOSING: 1,
  REFERRED: 1,
  IN_EXTERNAL_REPAIR: 2,
  AWAITING_APPROVAL: 2,
  AWAITING_RESPONSE: 2,
  IN_REPAIR: 3,
  READY_FOR_PICKUP: 4,
  COMPLETED: 5,
  CLOSED: 5,
};

// Clients read the same words here as in the portal.

const STATUS_COLORS: Record<string, string> = {
  RECEIVED:           "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",
  DIAGNOSING:         "border border-blue-400/30   bg-blue-500/10   text-blue-700   dark:text-blue-400",
  REFERRED:           "border border-slate-400/30 bg-slate-500/10 text-slate-700 dark:text-slate-400",
  IN_EXTERNAL_REPAIR: "border border-slate-400/30 bg-slate-500/10 text-slate-700 dark:text-slate-400",
  AWAITING_APPROVAL:  "border border-amber-400/30  bg-amber-500/10  text-amber-700  dark:text-amber-400",
  AWAITING_RESPONSE:  "border border-amber-400/30  bg-amber-500/10  text-amber-700  dark:text-amber-400",
  IN_REPAIR:          "border border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  READY_FOR_PICKUP:   "border border-emerald-400/30  bg-emerald-500/10  text-emerald-700  dark:text-emerald-400",
  COMPLETED:          "border border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  CLOSED:             "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",
};

// ── Page ──────────────────────────────────────────────────────────────────────

export async function generateMetadata({
  params,
}: {
  params: Promise<{ jobNumber: string[] }>;
}): Promise<Metadata> {
  const jobNumber = (await params).jobNumber.join("/");
  const owner = await prisma.job.findUnique({ where: { jobNumber }, select: { org: { select: { name: true, tradeKey: true } } } });
  // Repair keeps its words; a business in another trade says job.
  const repair = !owner?.org?.tradeKey || owner.org.tradeKey === "repair";
  return {
    title: await clientTabTitle(`${repair ? "Repair" : "Job"} status — ${jobNumber}`, owner?.org?.name),
    description: repair ? `Track the repair status of job ${jobNumber}.` : `Track the status of job ${jobNumber}.`,
    // One client's repair: not for search results.
    robots: { index: false, follow: false },
  };
}

/** The visitor proves the job is theirs with the last four digits of its phone number. */
async function unlockStatusAction(formData: FormData) {
  "use server";
  const jobNumber = String(formData.get("jobNumber") ?? "").trim();
  const digits = String(formData.get("digits") ?? "").trim();
  const path = statusPathFor(jobNumber);
  const result = await unlockJobStatus(jobNumber, digits);
  redirect(result === "ok" ? path : `${path}?locked=${result}`);
}

/**
 * The client approves a proof, design or quote from here (trade workspaces).
 * The pass is checked again: only a visitor who unlocked this job may approve.
 */
async function approveStageAction(formData: FormData) {
  "use server";
  const jobNumber = String(formData.get("jobNumber") ?? "").trim();
  const path = statusPathFor(jobNumber);
  const job = await prisma.job.findUnique({ where: { jobNumber }, select: { id: true } });
  const pass = job ? (await cookies()).get(statusPassCookieName(job.id))?.value : null;
  if (!job || !statusPassIsValid(job.id, pass)) redirect(path);
  const result = await approveStageFromStatusLink(job.id);
  redirect(result.ok ? `${path}?approved=1` : `${path}?approval=${encodeURIComponent(result.error)}`);
}

// The lock says nothing about the job, not even its trade: the same words
// show for every number, so a stranger cannot tell which numbers exist.
function StatusLock({ jobNumber, state, repair }: { jobNumber: string; state: string; repair: boolean }) {
  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-10 font-sans">
      <div className="mx-auto max-w-md space-y-5">
        <div>
          <p className="text-xs font-bold text-amber-600">Job status</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-gray-900">{jobNumber}</p>
        </div>
        <form action={unlockStatusAction} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <input type="hidden" name="jobNumber" value={jobNumber} />
          <div>
            <label htmlFor="digits" className="block text-sm font-semibold text-gray-800">
              Last 4 digits of your phone number
            </label>
            <p className="mt-1 text-[0.8125rem] text-gray-500">{repair ? "The number you gave us when you brought it in." : "The number you gave us when the job was booked."}</p>
            <input
              id="digits"
              name="digits"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{4}"
              maxLength={4}
              required
              className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-lg tracking-[0.4em] text-gray-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
            />
          </div>
          {state === "wrong" ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[0.8125rem] text-red-700">
              Those digits do not match this job number. Check both and try again.
            </p>
          ) : null}
          {state === "wait" ? (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-800">
              Too many tries. Please wait a while, or contact the shop.
            </p>
          ) : null}
          <button type="submit" className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700">
            Show the status
          </button>
        </form>
      </div>
    </div>
  );
}

export default async function PublicStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobNumber: string[] }>;
  searchParams: Promise<{ locked?: string; approved?: string; approval?: string }>;
}) {
  // Catch-all segment: slash-form numbers (EIS/2026/0041) arrive as clean path
  // segments and rejoin here, so no %2F encoding is needed in status links.
  const jobNumber = (await params).jobNumber.join("/");

  // Nothing about the job is read, or said to exist, until the visitor has
  // shown the last four digits of its phone number on this browser.
  const gate = await prisma.job.findUnique({ where: { jobNumber }, select: { id: true, org: { select: { tradeKey: true } } } });
  const pass = gate ? (await cookies()).get(statusPassCookieName(gate.id))?.value : null;
  if (!gate || !statusPassIsValid(gate.id, pass)) {
    return <StatusLock jobNumber={jobNumber} state={(await searchParams).locked ?? ""} repair={!gate?.org?.tradeKey || gate.org.tradeKey === "repair"} />;
  }

  const job = await prisma.job.findUnique({
    where: { jobNumber },
    select: {
      jobNumber: true,
      status: true,
      deviceType: true,
      brand: true,
      model: true,
      // serialOrImei is deliberately NOT selected. This page is public and
      // keyed on a job number, which is a sequential per-org counter — so
      // selecting it let anyone walk the number space and harvest device
      // serials and IMEIs across every tenant. The customer already knows
      // which device they handed in; the brand and model confirm it.
      repairTimeline: true,
      timelineMinMinutes: true,
      timelineMaxMinutes: true,
      receivedAt: true,
      completedAt: true,
      statusNote: true,
      org: { select: { name: true, slug: true } },
      orgId: true,
      stageKey: true,
    },
  });

  if (!job) notFound();

  // A business with a trade shows its own stages in its client words
  // (lib/trades); repair keeps the steps below.
  const trade = await loadOrgTrade(job.orgId).catch(() => null);
  const tradeStages = trade?.stages ?? null;
  // The trade's own colour and icon on its client's page (lib/trades/look); repair keeps amber.
  const look = trade ? tradeLook(trade.template.key) : null;
  const staged = tradeStages ? clientStageSteps(tradeStages, job) : null;
  // A stage the client approves from here (a proof, a design, a quote).
  const workspace = trade ? tradeWorkspace(trade.template.key) : null;
  const approval = tradeStages && workspace ? approvalStepFor(tradeStages, approvingStageKeys(tradeStages, workspace), job) : null;
  const { approved, approval: approvalError } = await searchParams;
  // What the client approves: the pictures the business marked for them (the
  // proof or design) and the price of the quotation they were sent.
  const [approvalPhotos, approvalQuote, approvalJob] = approval
    ? await Promise.all([
        prisma.photo.findMany({
          where: { job: { jobNumber }, visibility: "CLIENT" },
          orderBy: { uploadedAt: "desc" },
          take: 4,
          select: { id: true, label: true },
        }),
        prisma.quotation.findFirst({
          where: { job: { jobNumber }, status: "SENT", convertedToInvoiceId: null },
          orderBy: { createdAt: "desc" },
          select: { quoteNumber: true, totalAmount: true, currency: true },
        }),
        prisma.job.findUnique({ where: { jobNumber }, select: { clientBill: true, org: { select: { baseCurrency: true } } } }),
      ])
    : [[], null, null];
  const approvalPrice = approvalQuote
    ? formatMoney(Number(approvalQuote.totalAmount), normalizeCurrency(approvalQuote.currency, approvalJob?.org?.baseCurrency ?? "UGX"))
    : approvalJob?.clientBill
      ? formatMoney(approvalJob.clientBill, normalizeCurrency(approvalJob.org?.baseCurrency, "UGX"))
      : null;
  const itemWord = trade ? clientWordsFor(trade.template).item : "device";
  const steps: readonly { key: string; label: string; desc?: string }[] = staged ? staged.steps : STATUS_STEPS;
  const stepIndex = staged ? staged.index : STATUS_STEP_INDEX[job.status] ?? 0;
  const pageName = staged ? "Job status" : "Repair status";
  const isClosed = job.status === "CLOSED";
  // In East Africa Time, not the server's zone: after 21:00 UTC the server's
  // date is already tomorrow in Kampala.
  const fmt = (d: Date) => formatEATMediumDate(d);
  const ageDays = Math.floor((Date.now() - new Date(job.receivedAt).getTime()) / (1000 * 60 * 60 * 24));
  const isTerminal = job.status === "COMPLETED" || job.status === "CLOSED";
  const ageLabel = ageDays === 0 ? "Received today" : ageDays === 1 ? "1 day ago" : `${ageDays} days ago`;

  const timelineLabel = job.repairTimeline ??
    (job.timelineMinMinutes && job.timelineMaxMinutes
      ? formatMinutes(job.timelineMinMinutes, job.timelineMaxMinutes)
      : null);
  // Once it is ready, the repair is done however long it took.
  const overdue = !["READY_FOR_PICKUP", "DELIVERED"].includes(job.status) && pastEstimate(ageDays, job);

  const deviceName = shownDeviceName(job.brand, job.model);

  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-10 font-sans">
      <CountWhenShown event="Repair status seen" />
      <div className="mx-auto max-w-lg space-y-6">

        {/* Brand bar */}
        <div className="flex items-center justify-between">
          <div>
            <p className={`flex items-center gap-1.5 text-xs font-bold ${look ? "" : "text-amber-600"}`} style={look ? { color: look.ink } : undefined}>
              {look ? <TradeIcon shapes={look.icon} size={14} /> : null}
              {job.org?.name ?? "Repair Shop"}
            </p>
            <p className="text-[0.8125rem] text-gray-400">{pageName}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_COLORS[job.status] ?? "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"}`}>
            {clientStatusLabel(tradeStages, job)}
          </span>
        </div>

        {/* Job card */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          {/* Header */}
          <div
            className={`border-b px-5 py-4 ${look ? "" : "bg-amber-50 border-amber-100"}`}
            style={look ? { backgroundColor: `${look.accent}1F`, borderColor: `${look.accent}4D` } : undefined}
          >
            <p className={`text-[0.75rem] font-bold ${look ? "" : "text-amber-600"}`} style={look ? { color: look.ink } : undefined}>Job number</p>
            <p className="mt-0.5 text-2xl font-bold text-gray-900 tracking-tight">{job.jobNumber}</p>
          </div>

          {/* Device info */}
          <div className="px-5 py-4 space-y-1 border-b border-gray-100">
            <p className="text-[0.75rem] font-bold text-gray-400">{itemWord.charAt(0).toUpperCase() + itemWord.slice(1)}</p>
            {/* "Unknown" is the sentinel intake writes when brand or model was
                not captured, and it is filtered out of every internal view.
                This page is the only one a customer sees, and it printed the
                sentinel straight through — so someone checking on their repair
                was told their device was an "Unknown Unknown". With nothing to
                name, the device type below stands on its own. */}
            {staged ? (
              // A trade's job keeps its main answer (Suit, Banner) as the model.
              <p className="font-semibold text-gray-800">{job.model || itemWord}</p>
            ) : (
              <>
                {deviceName ? <p className="font-semibold text-gray-800">{deviceName}</p> : null}
                <p className={deviceName ? "text-sm text-gray-500" : "font-semibold text-gray-800"}>
                  {formatDeviceType(job.deviceType)}
                </p>
              </>
            )}
          </div>

          {/* Dates & timeline */}
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-100">
            <div>
              <p className="text-[0.75rem] font-bold text-gray-400">Received</p>
              <p className="mt-0.5 text-sm font-medium text-gray-700">{fmt(job.receivedAt)}</p>
              <p className="text-[0.8125rem] text-gray-400">{ageLabel}</p>
            </div>
            {job.completedAt ? (
              <div>
                <p className="text-[0.75rem] font-bold text-gray-400">Completed</p>
                <p className="mt-0.5 text-sm font-medium text-gray-700">{fmt(job.completedAt)}</p>
              </div>
            ) : !isTerminal ? (
              <div>
                {timelineLabel && overdue ? (
                  <>
                    <p className="text-[0.75rem] font-bold text-gray-400">Estimated time</p>
                    <p className="mt-0.5 text-sm font-semibold text-amber-600">Taking longer than expected</p>
                  </>
                ) : timelineLabel ? (
                  <>
                    <p className="text-[0.75rem] font-bold text-gray-400">Estimated time</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-700">{timelineLabel}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[0.75rem] font-bold text-gray-400">Wait time</p>
                    <p className={`mt-0.5 text-sm font-semibold ${ageDays > 7 ? "text-amber-600" : "text-gray-700"}`}>
                      {ageDays === 0 ? "Same day" : ageDays === 1 ? "1 day" : `${ageDays} days`}
                    </p>
                  </>
                )}
              </div>
            ) : null}
          </div>

          {/* Status note */}
          {job.statusNote && (
            <div className="px-5 py-4 border-b border-gray-100 bg-amber-50/50">
              <p className="text-[0.75rem] font-bold text-amber-600">Update from our team</p>
              <p className="mt-1 text-sm text-gray-700 leading-relaxed">{job.statusNote}</p>
            </div>
          )}

          {/* The client's approval (trade workspaces) */}
          {approval ? (
            <form action={approveStageAction} className="px-5 py-4 border-b border-gray-100 bg-emerald-50/60 space-y-2">
              <input type="hidden" name="jobNumber" value={job.jobNumber} />
              <p className="text-[0.75rem] font-bold text-emerald-700">{approval.current.clientLabel}</p>
              {approvalPhotos.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {approvalPhotos.map((p) => (
                    <a key={p.id} href={`/api/photos/${p.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray-200 bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo streamed by its own route */}
                      <img src={`/api/photos/${p.id}`} alt={p.label ?? "Proof"} className="h-32 w-full object-cover" />
                    </a>
                  ))}
                </div>
              ) : null}
              {approvalPrice ? (
                <p className="text-sm text-gray-800">
                  Price: <span className="font-semibold">{approvalPrice}</span>
                  {approvalQuote ? <span className="text-gray-500"> (quotation {approvalQuote.quoteNumber})</span> : null}
                </p>
              ) : null}
              <p className="text-sm text-gray-700">Happy with it? Approve here and we will go ahead. If you want changes, call or message us instead.</p>
              {approvalError ? <p className="text-sm text-red-600">{approvalError}</p> : null}
              <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700">
                Approve and go ahead
              </button>
            </form>
          ) : approved ? (
            <div className="px-5 py-4 border-b border-gray-100 bg-emerald-50/60">
              <p className="text-sm font-semibold text-emerald-700">Thank you. We have your approval and the work goes ahead.</p>
            </div>
          ) : null}

          {/* Progress stepper */}
          {!isClosed && (
            <div className="px-5 py-5">
              <p className="mb-4 text-[0.75rem] font-bold text-gray-400">Progress</p>
              <div className="space-y-0">
                {steps.map((step, i) => {
                  const done = i < stepIndex;
                  const active = i === stepIndex;
                  const future = i > stepIndex;
                  return (
                    <div key={step.key} className="flex gap-3">
                      {/* Line + dot column */}
                      <div className="flex flex-col items-center" style={{ width: 20 }}>
                        {/* A short top segment: the dot sits level with its label's first line. */}
                        <div className={`${staged ? "h-1.5" : "h-5"} w-0.5 ${i === 0 ? "opacity-0" : done || active ? "bg-amber-400" : "bg-gray-200"}`} />
                        <div className={`h-3 w-3 rounded-full border-2 flex-shrink-0 ${
                          active ? "border-amber-500 bg-amber-500" :
                          done   ? "border-amber-400 bg-amber-400" :
                                   "border-gray-300 bg-white"
                        }`} />
                        <div className={`flex-1 w-0.5 ${i === steps.length - 1 ? "opacity-0" : done ? "bg-amber-400" : "bg-gray-200"}`} />
                      </div>
                      {/* Label */}
                      <div className={`pb-4 ${staged ? "pt-0.5" : ""} ${future ? "opacity-40" : ""}`}>
                        <p className={`text-sm font-semibold ${active ? "text-amber-600" : done ? "text-gray-700" : "text-gray-500"}`}>
                          {step.label}
                        </p>
                        {active && step.desc ? (
                          <p className="text-xs text-gray-500 mt-0.5">{step.desc}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Closed state */}
          {isClosed && (
            <div className="px-5 py-5">
              <p className="text-sm text-gray-500">
                This job has been closed. Please contact us if you have any questions.
              </p>
            </div>
          )}
        </div>

        <div className="text-center">
          <p className="text-xs text-gray-500">
            {staged ? "Not satisfied with our work?" : "Not satisfied with your repair?"}{" "}
            <a
              href={`/feedback?ref=${encodeURIComponent(jobNumber)}`}
              className="font-medium text-amber-500 underline-offset-2 hover:underline"
            >
              Make a complaint →
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDeviceType(type: string): string {
  const map: Record<string, string> = {
    PHONE_ANDROID: "Android Phone",
    PHONE_IPHONE: "iPhone",
    TABLET: "Tablet",
    WINDOWS_PC: "Windows PC / Laptop",
    MAC: "Mac",
    OTHER: "Other Device",
  };
  return map[type] ?? type;
}

function formatMinutes(min: number, max: number): string {
  const fmt = (m: number) => {
    if (m < 60) return `${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h`;
    const d = Math.round(h / 24);
    return `${d} day${d !== 1 ? "s" : ""}`;
  };
  return `${fmt(min)} – ${fmt(max)}`;
}
