"use client";

import { useState } from "react";

export const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
export const label = "block text-[0.8125rem] font-medium text-[var(--ink)]";
export const star = <span className="text-red-600 dark:text-red-400">*</span>;

type Person = {
  id: string; name: string; hasAccount: boolean; branchId: string; monthlyPay: number;
  paye: boolean; nssf: boolean; method: string; tin: string | null; nssfNumber: string | null;
};

export function PersonFields({
  person,
  team,
  branches,
  methods,
  currency,
  taxes,
}: {
  /** The person being changed, or null when adding one. */
  person: Person | null;
  /** Staff accounts not on the pay list yet. */
  team: { id: string; name: string }[];
  /** Empty when the business has one branch. */
  branches: { id: string; name: string }[];
  methods: { value: string; label: string }[];
  currency: string;
  /** PAYE and NSSF are offered only where they apply. */
  taxes: boolean;
}) {
  const [userId, setUserId] = useState(team[0]?.id ?? "");
  const typeName = person ? !person.hasAccount : userId === "";

  return (
    <>
      {person ? <input type="hidden" name="id" value={person.id} /> : (
        <label className={label}>
          Who {star}
          <select name="userId" value={userId} onChange={(e) => setUserId(e.target.value)} className={`mt-1 ${field}`}>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="">Someone without a sign-in</option>
          </select>
        </label>
      )}
      {typeName ? (
        <label className={label}>
          Name {star}
          <input name="name" required maxLength={120} defaultValue={person?.name ?? ""} className={`mt-1 ${field}`} />
        </label>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Monthly pay ({currency}) {star}
          <input name="monthlyPay" type="number" min="0" step="0.01" required defaultValue={person?.monthlyPay ?? ""} className={`mt-1 ${field} text-right`} />
        </label>
        <label className={label}>
          How they are paid
          <select name="method" defaultValue={person?.method ?? "MOBILE_MONEY"} className={`mt-1 ${field}`}>
            {methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        {branches.length > 0 ? (
          <label className={label}>
            Branch
            <select name="branchId" defaultValue={person?.branchId ?? ""} className={`mt-1 ${field}`}>
              {person ? null : <option value="">{userId ? "Their own branch" : "Main branch"}</option>}
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : null}
      </div>

      {taxes ? (
        <>
          <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
            <input name="paye" type="checkbox" defaultChecked={person?.paye ?? false} className="h-4 w-4 rounded" />
            Take off PAYE
          </label>
          <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
            <input name="nssf" type="checkbox" defaultChecked={person?.nssf ?? false} className="h-4 w-4 rounded" />
            NSSF: 5% from them, 10% from you
          </label>
          <details className="rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: TIN, NSSF number</summary>
            <div className="grid gap-3 border-t border-[var(--line)] p-3 sm:grid-cols-2">
              <label className={label}>
                TIN
                <input name="tin" maxLength={20} defaultValue={person?.tin ?? ""} className={`mt-1 ${field}`} />
              </label>
              <label className={label}>
                NSSF number
                <input name="nssfNumber" maxLength={30} defaultValue={person?.nssfNumber ?? ""} className={`mt-1 ${field}`} />
              </label>
            </div>
          </details>
        </>
      ) : null}
    </>
  );
}
