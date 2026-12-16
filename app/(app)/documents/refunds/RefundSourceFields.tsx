"use client";

import { useState } from "react";

import { DocumentSourcePicker, type SourceGroup } from "@/components/documents/DocumentSourcePicker";

const label = "block text-xs font-semibold text-[var(--ink-muted)]";
const field =
  "mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

/**
 * What the refund is against, and the amount in that document's currency.
 * The exchange rate box appears only when that currency is not the books'
 * (design review Z4d); the action refuses a foreign refund without one.
 */
export function RefundSourceFields({
  groups,
  currencyBySource,
  baseCurrency,
}: {
  groups: SourceGroup[];
  /** Source key ("invoice:<id>") to the document's currency. */
  currencyBySource: Record<string, string>;
  baseCurrency: string;
}) {
  const [source, setSource] = useState("");
  const currency = currencyBySource[source] ?? baseCurrency;
  const foreign = currency !== baseCurrency;

  return (
    <>
      <div className={label}>
        For <span className="text-red-500">*</span>
        <div className="mt-1 font-normal">
          <DocumentSourcePicker
            name="sourceKey"
            required
            groups={groups}
            placeholder="Search by customer, number or job…"
            emptyLabel="Nothing refundable matches that"
            onSelect={setSource}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Amount ({currency}) <span className="text-red-500">*</span>
          <input name="amount" type="number" min="0.01" step="0.01" placeholder="0" required className={field} />
        </label>
        {foreign ? (
          <label className={label}>
            1 {currency} in {baseCurrency} <span className="text-red-500">*</span>
            <input name="exchangeRateToBase" type="number" min="0" step="any" required className={field} />
          </label>
        ) : null}
      </div>
    </>
  );
}
