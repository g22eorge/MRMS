"use client";

import { useState, useTransition } from "react";

export type SalariesResult = { error: string } | void;

/**
 * The form inside each Salaries dialog. A refusal shows here with everything
 * typed still in place; a save goes back to the list from the server.
 */
export function SalariesForm({
  action,
  submitLabel,
  children,
}: {
  action: (formData: FormData) => Promise<SalariesResult>;
  submitLabel: string;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setError(null);
        start(async () => {
          const result = await action(data);
          if (result?.error) setError(result.error);
        });
      }}
      className="space-y-3"
    >
      {error ? (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {children}
      <div className="flex items-center justify-end border-t border-[var(--line)] pt-3">
        <button type="submit" disabled={pending} className="btn-premium rounded-[10px] px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
