"use client";

import Link from "next/link";
import { useActionState } from "react";

import { buttonClasses } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";
export type UpdateClientState = { ok: boolean; error: string | null };

type ClientProfile = {
  fullName: string;
  phone: string;
  email: string | null;
  organization: string | null;
  address: string | null;
  accountNumber: string | null;
};

type Props = {
  client: ClientProfile;
  /** Prices and credit, for an administrator. */
  terms: { wholesale: boolean; creditLimit: number | null; currency: string } | null;
  /** The record itself: Cancel goes back there, as does a save. */
  cancelHref: string;
  action: (prev: UpdateClientState, formData: FormData) => Promise<UpdateClientState>;
};

const controlClass =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15 disabled:opacity-70";
const labelClass = "text-xs font-medium text-[var(--ink-muted)]";

/**
 * The client's details, opened by Edit in the record's header. Staff notes are
 * not here: they live in the record's "Notes for staff" card.
 */
export function ClientProfileCard({ client, terms, cancelHref, action }: Props) {
  const [state, formAction, pending] = useActionState(action, { ok: false, error: null } as UpdateClientState);

  return (
    <form action={formAction} className="dc-card space-y-4 px-3 py-2.5">
      <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Edit client</p>

      {state.error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">
          {state.error}
        </p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="f-fullName" className={labelClass}>Full name</label>
          <input id="f-fullName" name="fullName" required minLength={2} defaultValue={client.fullName} className={controlClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="f-phone" className={labelClass}>Phone</label>
          <input id="f-phone" name="phone" type="tel" required minLength={4} defaultValue={client.phone} className={controlClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="f-email" className={labelClass}>Email</label>
          <input id="f-email" name="email" type="email" defaultValue={client.email ?? ""} className={controlClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="f-organization" className={labelClass}>Business name</label>
          <input id="f-organization" name="organization" defaultValue={client.organization ?? ""} className={controlClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="f-address" className={labelClass}>Address or location</label>
          <input id="f-address" name="address" defaultValue={client.address ?? ""} className={controlClass} />
        </div>

        <div className="space-y-1">
          <label htmlFor="f-accountNumber" className={labelClass}>Account number</label>
          <input id="f-accountNumber" name="accountNumber" defaultValue={client.accountNumber ?? ""} className={controlClass} />
        </div>

        {terms ? (
          <>
            <div className="space-y-1">
              <label htmlFor="f-creditLimit" className={labelClass}>Credit limit ({terms.currency})</label>
              <input id="f-creditLimit" name="creditLimit" inputMode="decimal" placeholder="No limit" defaultValue={terms.creditLimit ?? ""} className={controlClass} />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-[0.8125rem] font-medium text-[var(--ink)]">
              <input type="hidden" name="termsShown" value="1" />
              <input type="checkbox" name="wholesale" value="1" defaultChecked={terms.wholesale} />
              Always gets wholesale prices
            </label>
          </>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <SubmitButton bare disabled={pending} className="btn-premium rounded-lg px-3 py-2 text-white disabled:opacity-60">
          {pending ? "Saving…" : "Save changes"}
        </SubmitButton>
        <Link href={cancelHref} className={buttonClasses("secondary", "md")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
