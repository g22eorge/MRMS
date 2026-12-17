import type { Metadata } from "next";
import { clientTabTitle } from "@/lib/client-tab-title";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { FeedbackNote, FeedbackShell, RatingChoice } from "@/components/feedback/RatingChoice";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { clientIpFrom } from "@/lib/client-ip";
import { recordComplaintOutcome } from "@/lib/complaint-loop";
import { parseRating } from "@/lib/feedback/rules";
import { feedbackKeyMatches } from "@/lib/feedback/token";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ c?: string }> }): Promise<Metadata> {
  const c = (await searchParams).c?.trim();
  const owner = c ? await prisma.complaint.findFirst({ where: { complaintNumber: c }, select: { org: { select: { name: true } } } }) : null;
  return { title: await clientTabTitle("Your complaint", owner?.org?.name), robots: { index: false, follow: false } };
}

/** The complaint an outcome link points at, or null when the key is not the one sent for it. */
async function complaintForLink(complaintNumber: string, key: string) {
  if (!complaintNumber || !key) return null;
  const complaint = await prisma.complaint.findUnique({
    where: { complaintNumber },
    select: {
      id: true, complaintNumber: true, status: true, resolution: true, ratedAt: true, satisfactionRating: true,
      org: { select: { name: true } },
    },
  });
  if (!complaint || !feedbackKeyMatches("complaint-outcome", complaint.id, key)) return null;
  return complaint;
}

export default async function ComplaintOutcomePage({ searchParams }: { searchParams: Promise<{ c?: string; k?: string; error?: string }> }) {
  const params = await searchParams;
  const number = String(params.c ?? "").trim();
  const key = String(params.k ?? "").trim();
  const complaint = await complaintForLink(number, key);

  if (!complaint) {
    return (
      <FeedbackShell shopName="Complaint follow-up" title="This link does not work">
        <FeedbackNote>Open the link from the message we sent you. If it still does not work, reply to that message and we will help.</FeedbackNote>
      </FeedbackShell>
    );
  }

  const shopName = complaint.org.name;

  if (complaint.ratedAt) {
    const unhappy = (complaint.satisfactionRating ?? 5) <= 2;
    return (
      <FeedbackShell shopName={shopName} title="Thank you">
        <FeedbackNote tone="good">
          {unhappy
            ? `We have reopened complaint ${complaint.complaintNumber} and someone will contact you.`
            : `Thank you for telling us. Complaint ${complaint.complaintNumber} is settled.`}
        </FeedbackNote>
      </FeedbackShell>
    );
  }

  if (complaint.status !== "RESOLVED" && complaint.status !== "CLOSED") {
    return (
      <FeedbackShell shopName={shopName} title="We are still working on it">
        <FeedbackNote>Complaint {complaint.complaintNumber} is not resolved yet. We will message you when it is.</FeedbackNote>
      </FeedbackShell>
    );
  }

  async function answerAction(formData: FormData) {
    "use server";
    const c = String(formData.get("c") ?? "");
    const k = String(formData.get("k") ?? "");
    const back = `/feedback/outcome?c=${encodeURIComponent(c)}&k=${encodeURIComponent(k)}`;
    const ip = clientIpFrom(await headers());
    const rl = await checkRateLimit(`complaint-outcome:${ip}`, { limit: 10, windowMs: 60 * 60_000 });
    if (!rl.allowed) redirect(`${back}&error=Too+many+tries.+Please+try+again+later.`);
    const target = await complaintForLink(c, k);
    if (!target) redirect(back);
    const rating = parseRating(formData.get("rating"));
    if (!rating) redirect(`${back}&error=Please+choose+a+number+from+1+to+5.`);
    const comment = String(formData.get("comment") ?? "").trim();
    if (comment.length > 2000) redirect(`${back}&error=Your+comment+is+too+long.`);
    await recordComplaintOutcome({ complaintId: target.id, rating, comment: comment || null });
    // The link goes back to itself, so without this the browser keeps showing
    // the empty form and the client thinks nothing was sent.
    revalidatePath("/feedback/outcome");
    redirect(back);
  }

  return (
    <FeedbackShell shopName={shopName} title="Is it settled?">
      <p className="text-center text-sm text-[var(--ink-muted)]">Complaint {complaint.complaintNumber}</p>
      {complaint.resolution?.trim() ? (
        <FeedbackNote>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">What we did</p>
          <p className="mt-1 whitespace-pre-wrap">{complaint.resolution.trim()}</p>
        </FeedbackNote>
      ) : null}
      {params.error ? <FeedbackNote tone="bad">{params.error}</FeedbackNote> : null}
      <form action={answerAction} className="space-y-4">
        <input type="hidden" name="c" value={complaint.complaintNumber} />
        <input type="hidden" name="k" value={key} />
        <div className="dc-card space-y-4 p-4">
          <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">How satisfied are you with how we handled it?</p>
          <RatingChoice low="Not settled" high="Fully settled" />
          <div>
            <label htmlFor="outcome-comment" className="mb-1 block text-[0.8125rem] font-semibold text-[var(--ink)]">
              Anything still wrong? <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
            </label>
            <textarea
              id="outcome-comment"
              name="comment"
              rows={3}
              maxLength={2000}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>
        </div>
        <SubmitButton bare pendingLabel="Sending" className="min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink,#0f172a)] hover:opacity-90">
          Send my answer
        </SubmitButton>
        <p className="text-center text-[0.75rem] text-[var(--ink-muted)]">A 1 or 2 reopens the complaint and we will contact you.</p>
      </form>
    </FeedbackShell>
  );
}
