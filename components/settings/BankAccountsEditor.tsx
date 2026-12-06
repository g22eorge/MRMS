"use client";

import { useState } from "react";

import { buttonClasses } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import type { BankAccount } from "@/lib/branding-accounts";

const EMPTY: BankAccount = { bankName: "", branch: "", accountName: "", accountNumber: "", swiftCode: "" };

const inputClass =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";

// The boxes of one account, in the order they are typed.
const FIELDS: Array<{ key: keyof BankAccount; label: string }> = [
  { key: "bankName", label: "Bank" },
  { key: "branch", label: "Branch" },
  { key: "accountName", label: "Account name" },
  { key: "accountNumber", label: "Account number" },
  { key: "swiftCode", label: "SWIFT code" },
];

type Row = { account: BankAccount; index: number };

export function BankAccountsEditor({ initial }: { initial: BankAccount[] }) {
  const [accounts, setAccounts] = useState<BankAccount[]>(initial.length > 0 ? initial : [{ ...EMPTY }]);

  const update = (i: number, field: keyof BankAccount, value: string) =>
    setAccounts((prev) => prev.map((a, idx) => (idx === i ? { ...a, [field]: value } : a)));

  const remove = (i: number) => setAccounts((prev) => prev.filter((_, idx) => idx !== i));
  const add = () => setAccounts((prev) => [...prev, { ...EMPTY }]);

  // Only keep accounts that have at least a bank name; serialise for the server action.
  const cleaned = accounts.filter((a) => a.bankName.trim() || a.accountNumber.trim());

  const rows: Row[] = accounts.map((account, index) => ({ account, index }));

  const removeButton = (i: number) =>
    accounts.length > 1 ? (
      <button
        type="button"
        onClick={() => remove(i)}
        aria-label={`Remove bank account ${i + 1}`}
        className={buttonClasses("secondary", "sm", { className: "text-red-600 dark:text-red-400" })}
      >
        Remove
      </button>
    ) : null;

  return (
    <div>
      <input type="hidden" name="paymentAccounts" value={JSON.stringify(cleaned)} />

      <DataTable
        frameless
        dense
        rows={rows}
        getRowKey={(row) => String(row.index)}
        columns={FIELDS.map(({ key, label }) => ({
          key,
          header: label,
          cell: (row: Row) => (
            <input
              aria-label={`${label}, account ${row.index + 1}`}
              className={inputClass}
              value={row.account[key] ?? ""}
              onChange={(e) => update(row.index, key, e.target.value)}
            />
          ),
        }))}
        actions={(row) => removeButton(row.index)}
        renderMobileCard={(row) => (
          <div className="space-y-2 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Bank account {row.index + 1}</p>
              {removeButton(row.index)}
            </div>
            {FIELDS.map(({ key, label }) => {
              const id = `bank-${row.index}-${key}`;
              return (
                <div key={key}>
                  <label htmlFor={id} className="mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]">{label}</label>
                  <input id={id} className={inputClass} value={row.account[key] ?? ""} onChange={(e) => update(row.index, key, e.target.value)} />
                </div>
              );
            })}
          </div>
        )}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--line)] px-4 py-3">
        <button type="button" onClick={add} className={buttonClasses("secondary", "sm")}>
          Add another bank account
        </button>
        <p className="text-[0.75rem] text-[var(--ink-muted)]">The SWIFT code is only needed for payments from abroad.</p>
      </div>
    </div>
  );
}
