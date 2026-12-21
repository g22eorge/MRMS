import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { clientTabTitle } from "@/lib/client-tab-title";
import { normalizeJobNumberInput, statusPathFor } from "@/lib/public-status-access";
import { unlockJobStatus } from "@/lib/public-status-unlock";
import { headers } from "next/headers";
import { isCommercialHost } from "@/lib/commercial-domain";

/**
 * Duukar serves every trade, so its address says "job"; the repair shop's own
 * address keeps "repair", the word its clients know.
 */
async function trackWords() {
  const duukar = isCommercialHost((await headers()).get("host"));
  return duukar
    ? { title: "Track your job", kicker: "Job status", work: "job", given: "The number you gave us when you booked the job.", contact: "contact us" }
    : { title: "Track your repair", kicker: "Repair status", work: "repair", given: "The number you gave us when you brought the device in.", contact: "contact the shop" };
}

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const w = await trackWords();
  return {
    title: await clientTabTitle(w.title),
    description: `Check where your ${w.work} is with your job number and the last four digits of your phone number.`,
    alternates: { canonical: "/status" },
  };
}

/**
 * "Track your repair": the one address a client can be given without a job
 * number in it. They type the number from their job card or message and the
 * last four digits of their phone; the check, the guess limit and the pass are
 * the same ones the job's own status page uses, so this form opens nothing that
 * page would not.
 */
async function trackRepairAction(formData: FormData) {
  "use server";
  const jobNumber = normalizeJobNumberInput(String(formData.get("jobNumber") ?? ""));
  const digits = String(formData.get("digits") ?? "").trim();
  const result = jobNumber ? await unlockJobStatus(jobNumber, digits) : "wrong";
  if (result === "ok") redirect(statusPathFor(jobNumber));
  redirect(`/status?error=${result}&job=${encodeURIComponent(jobNumber)}`);
}

export default async function TrackRepairPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; job?: string }>;
}) {
  const { error = "", job = "" } = await searchParams;
  const w = await trackWords();

  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-10 font-sans">
      <div className="mx-auto max-w-md space-y-5">
        <div>
          <p className="text-xs font-bold text-amber-600">{w.kicker}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">{w.title}</h1>
          <p className="mt-1 text-sm text-gray-500">
            Your job number is on your job card and in the messages we send you.
          </p>
        </div>
        <form action={trackRepairAction} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div>
            <label htmlFor="jobNumber" className="block text-sm font-semibold text-gray-800">
              Job number
            </label>
            <input
              id="jobNumber"
              name="jobNumber"
              defaultValue={job}
              placeholder="ABC-JOB-2612-0005"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base text-gray-900 outline-none placeholder:text-gray-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
            />
          </div>
          <div>
            <label htmlFor="digits" className="block text-sm font-semibold text-gray-800">
              Last 4 digits of your phone number
            </label>
            <p className="mt-1 text-[0.8125rem] text-gray-500">{w.given}</p>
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
          {error === "wrong" ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[0.8125rem] text-red-700">
              We could not find a {w.work} with that job number and those digits. Check both and try again.
            </p>
          ) : null}
          {error === "wait" ? (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-800">
              Too many tries. Please wait a while, or {w.contact}.
            </p>
          ) : null}
          <button type="submit" className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700">
            Show {w.work} status
          </button>
        </form>
        <p className="text-center text-[0.8125rem] text-gray-500">
          No job number?{" "}
          <Link href="/" className="font-semibold text-amber-700 underline underline-offset-4">
            Contact the shop
          </Link>
        </p>
      </div>
    </div>
  );
}
