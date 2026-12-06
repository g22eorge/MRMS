"use client";

import { useActionState, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

type UserPasswordResetState = {
  error?: string;
  success?: string;
};

const labelClass = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const fieldClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export function UserPasswordResetForm({
  userId,
  action,
}: {
  userId: string;
  action: (state: UserPasswordResetState, formData: FormData) => Promise<UserPasswordResetState>;
}) {
  const [state, formAction] = useActionState(action, {});
  const [isGenerating, setIsGenerating] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement | null>(null);

  function generateTempPassword(length = 14) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const values = new Uint32Array(length);
    crypto.getRandomValues(values);
    let out = "";
    for (let i = 0; i < values.length; i += 1) {
      out += alphabet[values[i] % alphabet.length];
    }
    return out;
  }

  async function generateAndCopy() {
    setIsGenerating(true);
    try {
      const temp = generateTempPassword();
      if (passwordRef.current) passwordRef.current.value = temp;
      if (confirmRef.current) confirmRef.current.value = temp;
      await navigator.clipboard.writeText(temp);
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <>
      <ConfirmDialog
        open={confirmOpen}
        title="Reset password?"
        description="This sets a new password and signs them out everywhere."
        confirmLabel="Reset password"
        variant="danger"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          formRef.current?.requestSubmit();
        }}
      />
      <form
        ref={formRef}
        action={formAction}
        className="space-y-3"
        onSubmit={(event) => {
          if (!confirmOpen) {
            event.preventDefault();
            setConfirmOpen(true);
          }
        }}
      >
        <input type="hidden" name="userId" value={userId} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`reset-password-${userId}`} className={labelClass}>New password (8 or more characters) *</label>
            <input
              id={`reset-password-${userId}`}
              ref={passwordRef}
              required
              minLength={8}
              type="password"
              name="password"
              autoComplete="new-password"
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`reset-confirm-${userId}`} className={labelClass}>Type it again *</label>
            <input
              id={`reset-confirm-${userId}`}
              ref={confirmRef}
              required
              minLength={8}
              type="password"
              name="confirm"
              autoComplete="new-password"
              className={fieldClass}
            />
          </div>
        </div>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Suggest a password fills both boxes and copies it, so you can pass it on.
        </p>
        {state.error ? <p className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
        {state.success ? <p className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">{state.success}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold">Reset password</button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => { void generateAndCopy(); }}
            className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold"
          >
            {isGenerating ? "Copying" : "Suggest a password"}
          </button>
        </div>
      </form>
    </>
  );
}
