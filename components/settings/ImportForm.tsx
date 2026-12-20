"use client";

import { useActionState, useId } from "react";

import { buttonClasses } from "@/components/ui/Button";
import type { ImportResult } from "@/app/(app)/settings/data/actions";

/** One spreadsheet upload, with what happened to each line afterwards. */
export function ImportForm({
  title,
  columns,
  templateHref,
  action,
}: {
  title: string;
  columns: string;
  templateHref: string;
  action: (state: ImportResult, formData: FormData) => Promise<ImportResult>;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const skipped = state.skipped ?? [];
  const fileId = useId();

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">{title}</h2>

      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Columns: {columns}{" "}
          <a href={templateHref} download className="font-semibold text-[var(--accent)] hover:underline">
            Download a template
          </a>
        </p>

        <form action={formAction} className="space-y-1">
          <label htmlFor={fileId} className="block text-[0.8125rem] font-medium text-[var(--ink)]">
            Spreadsheet file (CSV) <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={fileId}
              type="file"
              name="file"
              accept=".csv,text/csv"
              required
              className="min-w-0 flex-1 basis-56 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 text-[0.8125rem] text-[var(--ink)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--panel)] file:px-2.5 file:py-1 file:text-[0.8125rem] file:font-semibold file:text-[var(--ink)]"
            />
            <button type="submit" disabled={pending} className={buttonClasses("primary", "md")}>
              {pending ? "Importing" : "Import"}
            </button>
          </div>
        </form>

        {state.error ? (
          <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p>
        ) : null}

        {state.created !== undefined ? (
          <div role="status" className="space-y-2 border-t border-[var(--line)] pt-3 text-[0.8125rem]">
            <p className="font-semibold text-[var(--ink)]">
              {state.created} added
              {state.updated ? `, ${state.updated} already there given a follow-up date` : ""}
              {skipped.length > 0 ? `, ${skipped.length} skipped` : ""}.
            </p>
            {skipped.length > 0 ? (
              <ul className="max-h-48 space-y-0.5 overflow-y-auto text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                {skipped.slice(0, 200).map((item) => (
                  <li key={`${item.line}-${item.reason}`}>Line {item.line}: {item.reason}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
