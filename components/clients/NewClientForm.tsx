"use client";

import Link from "next/link";
import { useActionState } from "react";

import { DisclosureClose } from "@/components/shared/DisclosureRegion";
import { SubmitButton } from "@/components/ui/SubmitButton";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const boxClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

/** Why a client was not saved, and the client already there when that is why. */
export type NewClientRefusal = { error: string; existing?: { href: string; name: string } };

type State = { refused: NewClientRefusal | null; typed: Record<string, string> };

/**
 * A refused client keeps what was typed: the boxes are handed it back, where a
 * reload of the page used to empty them.
 */
export function NewClientForm({ action }: { action: (formData: FormData) => Promise<NewClientRefusal | undefined> }) {
  const [{ refused, typed }, save] = useActionState<State, FormData>(
    async (_prev, formData) => ({
      refused: (await action(formData)) ?? null,
      typed: Object.fromEntries([...formData].map(([key, value]) => [key, typeof value === "string" ? value : ""])),
    }),
    { refused: null, typed: {} },
  );
  const star = <span className="text-red-600 dark:text-red-400">*</span>;

  return (
    <form action={save} className={cardClass}>
      <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">New client</p>
      <div className="space-y-3 p-4">
        {refused ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-600 dark:text-red-400">
            {refused.error}
            {refused.existing ? <>{" "}<Link href={refused.existing.href} className="font-semibold underline">Open {refused.existing.name}</Link></> : null}
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Full name {star}</span>
            <input name="fullName" required minLength={2} defaultValue={typed.fullName} className={boxClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Phone number {star}</span>
            <input name="phone" required inputMode="tel" defaultValue={typed.phone} className={boxClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Email address</span>
            <input name="email" type="email" defaultValue={typed.email} className={boxClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Business name, if they are a business</span>
            <input name="organization" defaultValue={typed.organization} className={boxClass} />
          </label>
        </div>
        <details open={Boolean(typed.address || typed.accountNumber) || undefined}>
          <summary className="cursor-pointer text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">More: address and account number</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Address or location</span>
              <input name="address" defaultValue={typed.address} className={boxClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Account number</span>
              <input name="accountNumber" defaultValue={typed.accountNumber} className={boxClass} />
            </label>
          </div>
        </details>
        <div className="flex items-center gap-3">
          <SubmitButton bare className="btn-premium rounded-lg px-4 py-2.5 text-[0.8125rem] font-bold">
            Save client
          </SubmitButton>
          <DisclosureClose className="text-[0.8125rem] font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">
            Cancel
          </DisclosureClose>
        </div>
      </div>
    </form>
  );
}
