"use client";

import { useActionState } from "react";

import { buttonClasses } from "@/components/ui/Button";
import type { DeletionState } from "@/app/(app)/settings/data/actions";

export function DeleteWorkspaceForm({
  orgName,
  action,
}: {
  orgName: string;
  action: (state: DeletionState, formData: FormData) => Promise<DeletionState>;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3">
      <div className="max-w-sm">
        <label htmlFor="close-workspace-name" className="mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]">
          Type <strong>{orgName}</strong> to confirm <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
        </label>
        <input
          id="close-workspace-name"
          name="confirmName"
          required
          autoComplete="off"
          className="w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-red-500/50"
        />
      </div>
      {state.error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={buttonClasses("danger", "md", { className: "h-auto min-h-9 whitespace-normal py-1.5 text-left" })}>
        {pending ? "Closing" : "Close and delete this workspace"}
      </button>
    </form>
  );
}
