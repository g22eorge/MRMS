import type { Metadata } from "next";
import { isCareDomain } from "@/lib/org";
import { visitorHost } from "@/lib/site-url";
import { loadPortalWords } from "@/lib/trades/org-trade";
import { clientTabTitle } from "@/lib/client-tab-title";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { FeedbackNote, FeedbackShell, RatingChoice } from "@/components/feedback/RatingChoice";
import { submitJobRating } from "@/lib/feedback/job-rating";
import { parseRating, ratingOpensComplaint, ratingShowsReviewLink } from "@/lib/feedback/rules";
import { feedbackKeyMatches } from "@/lib/feedback/token";
import { publicReviewUrl } from "@/lib/notifications/client-messages";
import { prisma } from "@/lib/prisma";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { clientIpFrom } from "@/lib/client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { shownDeviceName } from "@/lib/jobs/device-name";

export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ job?: string }> }): Promise<Metadata> {
  const jobNumber = (await searchParams).job?.trim();
  const owner = jobNumber ? await prisma.job.findUnique({ where: { jobNumber }, select: { org: { select: { name: true, tradeKey: true } } } }) : null;
  const trade = Boolean(owner?.org?.tradeKey && owner.org.tradeKey !== "repair");
  return { title: await clientTabTitle(trade ? "Rate your job" : "Rate your repair", owner?.org?.name), robots: { index: false, follow: false } };
}

/** The job a rating link points at, or null when the link's key is not the one sent for it. */
async function jobForLink(jobNumber: string, key: string) {
  if (!jobNumber || !key) return null;
  const job = await prisma.job.findFirst({
    where: { jobNumber },
    select: {
      id: true, orgId: true, jobNumber: true,
      org: { select: { name: true, tradeKey: true } },
      brand: true, model: true,
      feedback: { select: { rating: true, complaint: { select: { complaintNumber: true } } } },
    },
  });
  if (!job || !feedbackKeyMatches("job-rating", job.id, key)) return null;
  return job;
}

export default async function RateJobPage({ searchParams }: { searchParams: Promise<{ job?: string; k?: string; error?: string }> }) {
  const params = await searchParams;
  const jobNumber = String(params.job ?? "").trim();
  const key = String(params.k ?? "").trim();
  const job = await jobForLink(jobNumber, key);

  if (!job) {
    return (
      <FeedbackShell shopName={isCareDomain(await visitorHost()) ? "Repair feedback" : "Feedback"} title="This link does not work">
        <FeedbackNote>Open the link from the message we sent you. If it still does not work, reply to that message and we will help.</FeedbackNote>
      </FeedbackShell>
    );
  }

  const shopName = job.org?.name?.trim() || (job.org?.tradeKey && job.org.tradeKey !== "repair" ? "Your team" : "Your repair team");

  if (job.feedback) {
    const { rating } = job.feedback;
    const reviewUrl = ratingShowsReviewLink(rating) ? publicReviewUrl(job.orgId ?? "") : "";
    return (
      <FeedbackShell shopName={shopName} title="Thank you">
        <FeedbackNote tone="good">
          <p className="font-bold">You rated job {job.jobNumber} {rating} out of 5.</p>
          {ratingOpensComplaint(rating) ? (
            <p className="mt-2">
              We are sorry it fell short. We have opened a complaint for you
              {job.feedback.complaint ? <> (reference <span className="mono font-bold">{job.feedback.complaint.complaintNumber}</span>)</> : null} and someone will contact you.
            </p>
          ) : (
            <p className="mt-2">It helps us do better for the next person.</p>
          )}
        </FeedbackNote>
        {reviewUrl ? (
          <a
            href={reviewUrl}
            target="_blank"
            rel="noopener"
            className="flex min-h-12 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink,#0f172a)] hover:opacity-90"
          >
            Share it in a Google review
          </a>
        ) : null}
      </FeedbackShell>
    );
  }

  async function rateAction(formData: FormData) {
    "use server";
    const jobNo = String(formData.get("job") ?? "");
    const k = String(formData.get("k") ?? "");
    const back = `/feedback/rate?job=${encodeURIComponent(jobNo)}&k=${encodeURIComponent(k)}`;
    const ip = clientIpFrom(await headers());
    const rl = await checkRateLimit(`job-rating:${ip}`, { limit: 10, windowMs: 60 * 60_000 });
    if (!rl.allowed) redirect(`${back}&error=Too+many+tries.+Please+try+again+later.`);
    const target = await jobForLink(jobNo, k);
    if (!target) redirect(back);
    const rating = parseRating(formData.get("rating"));
    if (!rating) redirect(`${back}&error=Please+choose+a+number+from+1+to+5.`);
    const comment = String(formData.get("comment") ?? "").trim();
    if (comment.length > 2000) redirect(`${back}&error=Your+comment+is+too+long.`);
    await submitJobRating({ jobId: target.id, rating, comment: comment || null });
    // The link goes back to itself, so without this the browser keeps showing
    // the empty form and the client thinks nothing was sent.
    revalidatePath("/feedback/rate");
    redirect(back);
  }

  // A trade's job names its item by its main answer (lib/trades).
  const words = await loadPortalWords(job.orgId ?? "");
  const device = words.work === "repair" ? shownDeviceName(job.brand, job.model) : job.model;
  return (
    <FeedbackShell shopName={shopName} title="How did we do?">
      <p className="text-center text-sm text-[var(--ink-muted)]">
        Job {job.jobNumber}{device ? ` · ${device}` : ""}
      </p>
      {params.error ? <FeedbackNote tone="bad">{params.error}</FeedbackNote> : null}
      <form action={rateAction} className="space-y-4">
        <input type="hidden" name="job" value={job.jobNumber} />
        <input type="hidden" name="k" value={key} />
        <div className="dc-card space-y-4 p-4">
          <RatingChoice low="Poor" high="Excellent" />
          <div>
            <label htmlFor="rate-comment" className="mb-1 block text-[0.8125rem] font-semibold text-[var(--ink)]">
              Anything you want us to know? <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
            </label>
            <textarea
              id="rate-comment"
              name="comment"
              rows={3}
              maxLength={2000}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>
        </div>
        <SubmitButton bare pendingLabel="Sending" className="min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink,#0f172a)] hover:opacity-90">
          Send my rating
        </SubmitButton>
      </form>
      <p className="text-center text-[0.75rem] text-[var(--ink-muted)]">
        Something went wrong with the {words.work}? <a href={`/feedback?ref=${encodeURIComponent(job.jobNumber).replace(/%2F/gi, "/")}`} className="inline-flex min-h-10 items-center font-semibold text-[var(--accent)] underline-offset-2 hover:underline">Tell us the details</a>
      </p>
    </FeedbackShell>
  );
}
