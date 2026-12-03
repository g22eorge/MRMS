import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { clientIpFrom } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import {
  phoneTailMatches,
  STATUS_PASS_MAX_AGE_SECONDS,
  statusPassCookieName,
  statusPassIsValid,
  statusPassValue,
} from "@/lib/public-status-access";
import { checkRateLimit } from "@/lib/rate-limit";
import type { Metadata } from "next";
import { formatEATMediumDate } from "@/lib/date-eat";

export const dynamic = "force-dynamic";

// ── Status display config ─────────────────────────────────────────────────────

const STATUS_STEPS = [
  { key: "RECEIVED",          label: "Received",          desc: "We have your device and it's in the queue." },
  { key: "DIAGNOSING",        label: "Diagnosing",         desc: "Our technician is assessing the fault." },
  { key: "AWAITING_APPROVAL", label: "Awaiting Approval",  desc: "We've sent you a quote — please approve to proceed." },
  { key: "IN_REPAIR",         label: "In Repair",          desc: "Repair work is underway." },
  { key: "READY_FOR_PICKUP",  label: "Ready for Pickup",   desc: "Your device is repaired and ready to collect." },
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

const STATUS_LABELS: Record<string, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosing",
  REFERRED: "Referred to Specialist",
  IN_EXTERNAL_REPAIR: "With External Technician",
  AWAITING_APPROVAL: "Awaiting Your Approval",
  AWAITING_RESPONSE: "Awaiting Response",
  IN_REPAIR: "In Repair",
  READY_FOR_PICKUP: "Ready for Pickup",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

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
  return {
    title: `Repair Status — ${jobNumber}`,
    description: `Track the repair status of job ${jobNumber}.`,
  };
}

/** The visitor proves the job is theirs with the last four digits of its phone number. */
async function unlockStatusAction(formData: FormData) {
  "use server";
  const jobNumber = String(formData.get("jobNumber") ?? "").trim();
  const digits = String(formData.get("digits") ?? "").trim();
  const path = `/status/${jobNumber.split("/").map(encodeURIComponent).join("/")}`;

  // Four digits is ten thousand guesses: a handful per address, and per job
  // whatever address they come from.
  const ip = clientIpFrom(await headers());
  const byIp = await checkRateLimit(`status-unlock:${ip}`, { limit: 10, windowMs: 15 * 60_000 });
  const byJob = await checkRateLimit(`status-unlock-job:${jobNumber.toLowerCase()}`, { limit: 10, windowMs: 60 * 60_000 });
  if (!byIp.allowed || !byJob.allowed) redirect(`${path}?locked=wait`);

  const job = await prisma.job.findUnique({
    where: { jobNumber },
    select: { id: true, client: { select: { phone: true } } },
  });
  // The same answer for a job that does not exist as for wrong digits.
  if (!job || !phoneTailMatches(job.client?.phone, digits)) redirect(`${path}?locked=wrong`);

  (await cookies()).set(statusPassCookieName(job.id), statusPassValue(job.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/status",
    maxAge: STATUS_PASS_MAX_AGE_SECONDS,
  });
  redirect(path);
}

function StatusLock({ jobNumber, state }: { jobNumber: string; state: string }) {
  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-10 font-sans">
      <div className="mx-auto max-w-md space-y-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-600">Repair Status Tracker</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-gray-900">{jobNumber}</p>
        </div>
        <form action={unlockStatusAction} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <input type="hidden" name="jobNumber" value={jobNumber} />
          <div>
            <label htmlFor="digits" className="block text-sm font-semibold text-gray-800">
              Last 4 digits of your phone number
            </label>
            <p className="mt-1 text-[0.8125rem] text-gray-500">The number you gave us when you brought the device in.</p>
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
            Show repair status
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
  searchParams: Promise<{ locked?: string }>;
}) {
  // Catch-all segment: slash-form numbers (EIS/2026/0041) arrive as clean path
  // segments and rejoin here, so no %2F encoding is needed in status links.
  const jobNumber = (await params).jobNumber.join("/");

  // Nothing about the job is read, or said to exist, until the visitor has
  // shown the last four digits of its phone number on this browser.
  const gate = await prisma.job.findUnique({ where: { jobNumber }, select: { id: true } });
  const pass = gate ? (await cookies()).get(statusPassCookieName(gate.id))?.value : null;
  if (!gate || !statusPassIsValid(gate.id, pass)) {
    return <StatusLock jobNumber={jobNumber} state={(await searchParams).locked ?? ""} />;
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
    },
  });

  if (!job) notFound();

  const stepIndex = STATUS_STEP_INDEX[job.status] ?? 0;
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

  const deviceName = [job.brand, job.model].filter((v) => v && v !== "Unknown").join(" ");

  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-10 font-sans">
      <div className="mx-auto max-w-lg space-y-6">

        {/* Brand bar */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-amber-600">
              {job.org?.name ?? "Repair Shop"}
            </p>
            <p className="text-[0.8125rem] text-gray-400">Repair Status Tracker</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_COLORS[job.status] ?? "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"}`}>
            {STATUS_LABELS[job.status] ?? job.status}
          </span>
        </div>

        {/* Job card */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          {/* Header */}
          <div className="bg-amber-50 border-b border-amber-100 px-5 py-4">
            <p className="text-[0.75rem] font-bold uppercase tracking-widest text-amber-600">Job Number</p>
            <p className="mt-0.5 text-2xl font-bold text-gray-900 tracking-tight">{job.jobNumber}</p>
          </div>

          {/* Device info */}
          <div className="px-5 py-4 space-y-1 border-b border-gray-100">
            <p className="text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Device</p>
            {/* "Unknown" is the sentinel intake writes when brand or model was
                not captured, and it is filtered out of every internal view.
                This page is the only one a customer sees, and it printed the
                sentinel straight through — so someone checking on their repair
                was told their device was an "Unknown Unknown". With nothing to
                name, the device type below stands on its own. */}
            {deviceName ? <p className="font-semibold text-gray-800">{deviceName}</p> : null}
            <p className={deviceName ? "text-sm text-gray-500" : "font-semibold text-gray-800"}>
              {formatDeviceType(job.deviceType)}
            </p>
          </div>

          {/* Dates & timeline */}
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-100">
            <div>
              <p className="text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Received</p>
              <p className="mt-0.5 text-sm font-medium text-gray-700">{fmt(job.receivedAt)}</p>
              <p className="text-[0.8125rem] text-gray-400">{ageLabel}</p>
            </div>
            {job.completedAt ? (
              <div>
                <p className="text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Completed</p>
                <p className="mt-0.5 text-sm font-medium text-gray-700">{fmt(job.completedAt)}</p>
              </div>
            ) : !isTerminal ? (
              <div>
                {timelineLabel ? (
                  <>
                    <p className="text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Est. Time</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-700">{timelineLabel}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Wait Time</p>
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
              <p className="text-[0.75rem] font-bold uppercase tracking-widest text-amber-600">Update from our team</p>
              <p className="mt-1 text-sm text-gray-700 leading-relaxed">{job.statusNote}</p>
            </div>
          )}

          {/* Progress stepper */}
          {!isClosed && (
            <div className="px-5 py-5">
              <p className="mb-4 text-[0.75rem] font-bold uppercase tracking-widest text-gray-400">Progress</p>
              <div className="space-y-0">
                {STATUS_STEPS.map((step, i) => {
                  const done = i < stepIndex;
                  const active = i === stepIndex;
                  const future = i > stepIndex;
                  return (
                    <div key={step.key} className="flex gap-3">
                      {/* Line + dot column */}
                      <div className="flex flex-col items-center" style={{ width: 20 }}>
                        <div className={`h-5 w-0.5 ${i === 0 ? "opacity-0" : done || active ? "bg-amber-400" : "bg-gray-200"}`} />
                        <div className={`h-3 w-3 rounded-full border-2 flex-shrink-0 ${
                          active ? "border-amber-500 bg-amber-500" :
                          done   ? "border-amber-400 bg-amber-400" :
                                   "border-gray-300 bg-white"
                        }`} />
                        <div className={`flex-1 w-0.5 ${i === STATUS_STEPS.length - 1 ? "opacity-0" : done ? "bg-amber-400" : "bg-gray-200"}`} />
                      </div>
                      {/* Label */}
                      <div className={`pb-4 ${future ? "opacity-40" : ""}`}>
                        <p className={`text-sm font-semibold ${active ? "text-amber-600" : done ? "text-gray-700" : "text-gray-500"}`}>
                          {step.label}
                        </p>
                        {(active) && (
                          <p className="text-xs text-gray-500 mt-0.5">{step.desc}</p>
                        )}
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

        <div className="space-y-2 text-center">
          <p className="text-xs text-gray-400">
            This page is publicly accessible via your job number only. No personal information is displayed.
          </p>
          <p className="text-xs text-gray-500">
            Not satisfied with your repair?{" "}
            <a
              href={`/feedback?ref=${encodeURIComponent(jobNumber)}`}
              className="font-medium text-amber-500 underline-offset-2 hover:underline"
            >
              Submit a complaint →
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
