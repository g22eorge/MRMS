import Link from "next/link";

import { COMPLAINT_STATUS_LABELS } from "@/lib/complaints";
import { docNo } from "@/lib/document-number-display";

/**
 * What the client said about a job, above its tabs: the rating they gave
 * after delivery and any complaints raised against it.
 */
export function JobClientVoice({
  rating,
  complaints,
}: {
  rating: { rating: number; comment: string | null; createdAt: Date } | null;
  complaints: Array<{ id: string; complaintNumber: string; status: string; satisfactionRating: number | null }>;
}) {
  const open = complaints.filter((c) => c.status !== "RESOLVED" && c.status !== "CLOSED").length;
  const tone = open > 0 || (rating && rating.rating <= 2) ? "border-red-300/60 bg-red-500/5" : "border-[var(--line)] bg-[var(--panel)]";
  return (
    <section aria-label="Client feedback" className={`mb-3 rounded-xl border px-4 py-3 text-[0.8125rem] ${tone}`}>
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <p className="font-bold text-[var(--ink)]">Client feedback</p>
        {rating ? (
          <p className="text-[var(--ink)]">
            Rated <span className="font-bold tabular-nums">{rating.rating} out of 5</span>
            <span className="text-[var(--ink-muted)]"> on {rating.createdAt.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" })}</span>
          </p>
        ) : null}
        {complaints.map((c) => (
          <Link key={c.id} href={`/complaints?edit=${c.id}`} className="font-semibold text-[var(--accent)] underline-offset-2 hover:underline">
            Complaint {docNo(c.complaintNumber)} · {COMPLAINT_STATUS_LABELS[c.status] ?? c.status}
            {c.satisfactionRating ? ` · client ${c.satisfactionRating} out of 5` : ""}
          </Link>
        ))}
      </div>
      {rating?.comment ? <p className="mt-1 text-[var(--ink-muted)] [overflow-wrap:anywhere]">“{rating.comment}”</p> : null}
    </section>
  );
}
