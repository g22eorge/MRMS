"use client";

import { enumLabel } from "@/lib/labels";
import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { buttonClasses } from "@/components/ui/Button";
import { updateProfileAction, type UpdateProfileState } from "@/app/(app)/settings/profile/actions";

function SaveButton({ variant }: { variant: "page" | "compact" }) {
  const { pending } = useFormStatus();

  if (variant === "compact") {
    return (
      <button
        type="submit"
        disabled={pending}
        className="btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save"}
      </button>
    );
  }

  return (
    <button
      type="submit"
      disabled={pending}
      className={buttonClasses("primary", "md")}
    >
      {pending ? "Saving" : "Save changes"}
    </button>
  );
}

export function ProfileForm({
  name,
  email,
  role,
  phone,
  variant = "page",
  footerHint,
}: {
  name: string;
  email: string;
  role: string;
  phone: string | null;
  variant?: "page" | "compact";
  footerHint?: React.ReactNode;
}) {
  const router = useRouter();
  const initialState: UpdateProfileState = {};
  const [state, formAction] = useActionState(updateProfileAction, initialState);
  const isCompact = variant === "compact";
  const idPrefix = isCompact ? "sp-" : "";

  useEffect(() => {
    if (state.success) {
      if (isCompact) {
        toast.success("Profile updated");
      }
      router.refresh();
    }
    if (state.error && isCompact) {
      toast.error(state.error);
    }
  }, [isCompact, router, state.error, state.success]);

  const fieldClass =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const metaLabelClass = "text-[0.6875rem] font-bold text-[var(--ink-muted)]";
  const metaValueClass = "mt-0.5 break-all text-[0.8125rem] font-semibold text-[var(--ink)]";

  // ── Compact variant (settings popover) — unchanged shape ──
  if (isCompact) {
    return (
      <form action={formAction} className="mt-3 space-y-2">
        <div>
          <label htmlFor={`${idPrefix}name`} className={labelClass}>Name</label>
          <input id={`${idPrefix}name`} name="name" defaultValue={name} required minLength={2} maxLength={80} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={`${idPrefix}phone`} className={labelClass}>Phone</label>
          <input id={`${idPrefix}phone`} name="phone" defaultValue={phone ?? ""} maxLength={30} placeholder="+256…" className={fieldClass} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
            <p className={metaLabelClass}>Email</p>
            <p className={metaValueClass}>{email}</p>
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
            <p className={metaLabelClass}>Role</p>
            <p className={metaValueClass}>{enumLabel(role)}</p>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <SaveButton variant="compact" />
          {footerHint}
        </div>
      </form>
    );
  }

  // ── Page variant — editable details, then the sign-in facts that cannot be edited here ──
  const pageLabel = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
  const pageField =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  return (
    <form action={formAction} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Your details</p>

      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Handoffs, approvals and client messages use these details.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${idPrefix}name`} className={pageLabel}>
              Name <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
            </label>
            <input
              id={`${idPrefix}name`}
              name="name"
              defaultValue={name}
              required
              minLength={2}
              maxLength={80}
              className={pageField}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${idPrefix}phone`} className={pageLabel}>Phone</label>
            <input
              id={`${idPrefix}phone`}
              name="phone"
              defaultValue={phone ?? ""}
              maxLength={30}
              className={pageField}
            />
          </div>
        </div>

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-[0.8125rem] font-medium text-[var(--ink)]">Email</dt>
            <dd className="mt-1 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{email}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[0.8125rem] font-medium text-[var(--ink)]">Role</dt>
            <dd className="mt-1 text-[0.8125rem] text-[var(--ink-muted)]">{enumLabel(role)}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          <SaveButton variant="page" />
          {state.error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
          {state.success ? <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">{state.success}</p> : null}
        </div>
      </div>
    </form>
  );
}
