"use client";

import { useActionState, useMemo, useRef } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";
import type { Role } from "@prisma/client";

import { type InviteState } from "@/lib/invites";

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
    >
      {pending ? "Working" : "Get invite link"}
    </button>
  );
}

type Props = {
  inviteAction: (prev: InviteState, formData: FormData) => Promise<InviteState>;
  roleOptions: Array<{ value: Role; label: string }>;
};

const initial: InviteState = {};

const labelClass = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const fieldClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export function InvitePanel({ inviteAction, roleOptions }: Props) {
  const [state, action] = useActionState(inviteAction, initial);
  const urlRef = useRef<HTMLInputElement>(null);
  const uniqueRoleOptions = useMemo(() => {
    const seen = new Set<Role>();
    return roleOptions.filter((option) => {
      if (seen.has(option.value)) return false;
      seen.add(option.value);
      return true;
    });
  }, [roleOptions]);

  const handleCopy = () => {
    if (!state.inviteUrl) return;
    navigator.clipboard.writeText(state.inviteUrl).then(() => {
      toast.success("Invite link copied");
    });
  };

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Invite someone with a link</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          The link works for 7 days. Send it any way you like and they set their own password.
        </p>

        <form action={action} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="invite-email" className={labelClass}>Their email *</label>
              <input id="invite-email" required type="email" name="email" autoComplete="off" className={fieldClass} />
            </div>
            <div className="space-y-1">
              <label htmlFor="invite-role" className={labelClass}>Role</label>
              <select id="invite-role" name="role" defaultValue="OPS" className={fieldClass}>
                {uniqueRoleOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>
          <SendButton />
        </form>

        {(state.fieldErrors?.email || state.fieldErrors?.role) && (
          <p className="text-[0.8125rem] text-red-600 dark:text-red-400">
            {state.fieldErrors.email?.[0] ?? state.fieldErrors.role?.[0]}
          </p>
        )}

        {state.error && (
          <p className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p>
        )}

        {state.inviteUrl && (
          <div className="space-y-1">
            <label htmlFor="invite-link" className={labelClass}>Invite link</label>
            <div className="flex flex-wrap gap-2">
              <input
                id="invite-link"
                ref={urlRef}
                readOnly
                value={state.inviteUrl ?? ""}
                onClick={() => urlRef.current?.select()}
                className={`${fieldClass} min-w-0 flex-1 cursor-pointer text-[var(--ink-muted)]`}
              />
              <button
                type="button"
                onClick={handleCopy}
                className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold"
              >
                Copy
              </button>
            </div>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Copy the link and send it to them.</p>
          </div>
        )}
      </div>
    </section>
  );
}
