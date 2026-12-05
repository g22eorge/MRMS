/**
 * Five large choices, 1 to 5, as plain radio buttons so the page works with
 * no script. The words under the ends say which way the scale runs.
 */
export function RatingChoice({ name = "rating", low, high }: { name?: string; low: string; high: string }) {
  return (
    <fieldset>
      <legend className="sr-only">Your rating, from 1 to 5</legend>
      <div className="grid grid-cols-5 gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="relative block cursor-pointer">
            <input type="radio" name={name} value={n} required className="peer sr-only" aria-label={`${n} out of 5`} />
            <span className="flex h-14 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] text-lg font-black text-[var(--ink)] transition peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent)] peer-checked:text-[var(--accent-ink,#0f172a)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent)]">
              {n}
            </span>
          </label>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.75rem] text-[var(--ink-muted)]">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </fieldset>
  );
}

export function FeedbackShell({ shopName, title, children }: { shopName: string; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--bg)] p-4">
      <div className="mx-auto max-w-md space-y-4 py-8">
        <div className="text-center">
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">{shopName}</p>
          <h1 className="mt-1 text-xl font-black text-[var(--ink)]">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FeedbackNote({ tone = "plain", children }: { tone?: "plain" | "good" | "bad"; children: React.ReactNode }) {
  const style =
    tone === "good"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
      : tone === "bad"
        ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400"
        : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)]";
  return <div className={`rounded-xl border px-4 py-4 text-sm ${style}`}>{children}</div>;
}
