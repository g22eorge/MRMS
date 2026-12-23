"use client";

import { quoteLinesFor, type PriceListEntry } from "@/lib/trades/price-list";
import Link from "next/link";
import { useMemo, useState, useTransition, type FormEvent } from "react";

import { useRouter } from "next/navigation";

import { TaxToggleField } from "@/components/forms";
import { LineItemTotals } from "@/components/forms/LineItemTotals";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { commercialLineTotal, emptyCommercialLineItem } from "@/lib/forms/line-items";
import { repriceLine, unitPriceFor, unitsOfItem } from "@/lib/inventory/item-price";
import { CommercialLineItemsEditor } from "@/components/forms";
import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { eatDateKey } from "@/lib/date-eat";

type ClientOption = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  organization: string | null;
  address: string | null;
  wholesale?: boolean;
};
type LeadOption = {
  id: string;
  fullName: string;
  phone: string | null;
  organization: string | null;
  interest: string | null;
};
type PartOption = { id: string; sku: string; name: string; unitCost: number | null; sellingPrice?: number | null; wholesalePrice?: number | null; wholesaleMinQty?: number | null; taxable?: boolean; taxRate?: number | null; qtyOnHand: number };
type TaxRateOption = { id: string; name: string; code: string; rate: number; isDefault: boolean };

type CustomerSource = {
  key: string;
  kind: "client" | "lead";
  id: string;
  title: string;
  badge: string;
  meta: string;
  detail: string;
  searchable: string;
};

type Props = {
  leadId?: string;
  clientId?: string;
  currency: string;
  /** Currencies the business has switched on, home currency included. */
  currencies?: readonly string[];
  /** The standalone page shows Cancel; the dialog's header already has one. */
  showCancel?: boolean;
  canOverrideDiscount: boolean;
  /** Whether the Tax rates page opens for this person (ADMIN and MANAGER). */
  canEditTaxRates?: boolean;
  clients: ClientOption[];
  leads: LeadOption[];
  parts: PartOption[];
  /** The business's price list (lib/trades/price-list): services and kits. */
  priceList?: PriceListEntry[];
  taxRates: TaxRateOption[];
  defaultTaxApplicable: boolean;
  defaultTaxRate: number;
  defaultTaxLabel: string;
  /** People the sale can be credited to; no list, no picker. */
  salesPeople?: Array<{ id: string; name: string }>;
  /** Picked to begin with: the person raising the quotation. */
  defaultSalesPersonId?: string;
  initialData?: {
    issueDate?: string;
    validUntil?: string;
    notes?: string;
    taxEnabled?: boolean;
    taxRate?: number;
    taxLabel?: string;
    lines?: Array<{
      description?: string;
      quantity?: number;
      unitPrice?: number;
      discount?: number;
    }>;
  };
  submitLabel?: string;
};

export function NewQuotationForm({
  leadId,
  clientId,
  currency,
  currencies,
  showCancel = true,
  canOverrideDiscount,
  canEditTaxRates = false,
  clients,
  leads,
  parts,
  priceList = [],
  taxRates,
  defaultTaxApplicable,
  defaultTaxRate,
  defaultTaxLabel,
  initialData,
    submitLabel = "Create quotation",
  salesPeople,
  defaultSalesPersonId,
}: Props) {
  const [salesPersonId, setSalesPersonId] = useState(defaultSalesPersonId ?? "");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A quote may be raised in a currency the business does not keep its books
  // in. `currency` is the org's own; docCurrency is what this quote is priced
  // in, and they are usually the same.
  const [docCurrency, setDocCurrency] = useState(currency);
  const [exchangeRate, setExchangeRate] = useState("");
  const isForeign = docCurrency !== currency;
  const initialSourceKey = clientId ? `client:${clientId}` : leadId ? `lead:${leadId}` : "";
  const [customerMode, setCustomerMode] = useState<"existing" | "new">("existing");
  const [sourceQuery, setSourceQuery] = useState("");
  const [selectedSourceKey, setSelectedSourceKey] = useState(initialSourceKey);
  const [newClient, setNewClient] = useState({
    fullName: "",
    phone: "",
    email: "",
    organization: "",
    address: "",
  });
  const { lines, setLines, addLine, removeLine, updateLine, serialize, replaceLines } = useLineItemsState(emptyCommercialLineItem);
  const [issueDate, setIssueDate] = useState(
    initialData?.issueDate ?? eatDateKey(),
  );
  const [validUntil, setValidUntil] = useState(initialData?.validUntil ?? "");
  const [notes, setNotes] = useState(initialData?.notes ?? "");
  const initialTaxKey = taxRates.find((rate) => rate.isDefault)?.id
    ? `rate:${taxRates.find((rate) => rate.isDefault)?.id}`
    : taxRates[0]?.id
      ? `rate:${taxRates[0].id}`
      : "branding";
  const [taxEnabled, setTaxEnabled] = useState(defaultTaxApplicable);
  const [selectedTaxKey, setSelectedTaxKey] = useState(initialTaxKey);

  const customerSources = useMemo<CustomerSource[]>(() => {
    const clientSources = clients.map((client) => {
      const meta = [clientContactName(client), client.phone, client.email].filter(Boolean).join(" - ");
      const detail = client.address ?? "Client record";
      return {
        key: `client:${client.id}`,
        kind: "client" as const,
        id: client.id,
        title: clientDisplayName(client),
        badge: "Client",
        meta,
        detail,
        searchable: [client.fullName, client.phone, client.email, client.organization, client.address].filter(Boolean).join(" ").toLowerCase(),
      };
    });
    const leadSources = leads.map((lead) => {
      const meta = [lead.phone, lead.organization].filter(Boolean).join(" - ");
      const detail = lead.interest ?? "Lead opportunity";
      return {
        key: `lead:${lead.id}`,
        kind: "lead" as const,
        id: lead.id,
        title: lead.fullName,
        badge: "Lead",
        meta,
        detail,
        searchable: [lead.fullName, lead.phone, lead.organization, lead.interest].filter(Boolean).join(" ").toLowerCase(),
      };
    });
    return [...clientSources, ...leadSources];
  }, [clients, leads]);

  const filteredSources = useMemo(() => {
    const query = sourceQuery.trim().toLowerCase();
    const sourceList = query
      ? customerSources.filter((source) => source.searchable.includes(query))
      : customerSources;
    return sourceList.slice(0, 24);
  }, [customerSources, sourceQuery]);

  const selectedSource = customerSources.find((source) => source.key === selectedSourceKey) ?? null;
  const taxOptions = useMemo(() => {
    const rateOptions = taxRates.map((rate) => ({
      key: `rate:${rate.id}`,
      label: `${rate.code} - ${rate.rate}%`,
      taxLabel: rate.code,
      taxRate: rate.rate,
    }));
    if (rateOptions.length > 0) return rateOptions;
    return [{
      key: "branding",
      label: `${defaultTaxLabel || "VAT"} - ${Number(defaultTaxRate) || 0}%`,
      taxLabel: defaultTaxLabel || "VAT",
      taxRate: Number(defaultTaxRate) || 0,
    }];
  }, [taxRates, defaultTaxLabel, defaultTaxRate]);
  const selectedTax = taxOptions.find((option) => option.key === selectedTaxKey) ?? taxOptions[0];

  // A price list service adds one line; a kit adds each of its stock items,
  // keeping the stock link, so the invoice and stock follow as for any item.
  function addFromPriceList(entryId: string) {
    const entry = priceList.find((e) => e.id === entryId);
    if (!entry) return;
    const partMap = new Map(parts.map((p) => [p.id, { name: p.name, sellingPrice: p.sellingPrice ?? p.unitCost ?? null }]));
    const drafts = quoteLinesFor(entry, partMap).map((d) => ({ ...emptyCommercialLineItem(), ...d, partId: d.partId ?? "" }));
    const kept = lines.filter((l) => l.description.trim()).map(({ key: _key, ...rest }) => rest);
    replaceLines([...kept, ...drafts]);
  }

  const isWholesale = (sourceKey: string) => Boolean(clients.find((c) => `client:${c.id}` === sourceKey)?.wholesale);

  // The client or a quantity changed: a line at one of the item's own prices
  // follows the rule (lib/inventory/item-price.ts); a negotiated one stays.
  function reprice(nextLines: typeof lines, wholesaleClient: boolean) {
    setLines(nextLines.map((line) => {
      const part = line.partId ? parts.find((p) => p.id === line.partId) : undefined;
      if (!part || part.wholesalePrice == null || isForeign) return line;
      const unitPrice = repriceLine({ ...part, sellingPrice: part.sellingPrice ?? null }, { unitPrice: line.unitPrice, packSize: 1 }, { wholesaleClient, units: unitsOfItem(nextLines, part.id) });
      return unitPrice === line.unitPrice ? line : { ...line, unitPrice };
    }));
  }

  function chooseSource(sourceKey: string) {
    setSelectedSourceKey(sourceKey);
    reprice(lines, isWholesale(sourceKey));
  }

  function changeLine(key: number, patch: Partial<(typeof lines)[number]>) {
    if (patch.quantity === undefined && patch.partId === undefined) return updateLine(key, patch);
    reprice(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)), isWholesale(selectedSourceKey));
  }

  function selectPart(key: number, partId: string) {
    const part = parts.find((item) => item.id === partId);
    reprice(
      lines.map((line) => (line.key === key
        ? { ...line, partId, description: part ? part.name : "", unitPrice: part?.sellingPrice ?? part?.wholesalePrice ?? part?.unitCost ?? 0 }
        : line)),
      isWholesale(selectedSourceKey),
    );
  }

  function lowestPriceFor(line: (typeof lines)[number]) {
    const part = line.partId ? parts.find((p) => p.id === line.partId) : undefined;
    return part ? unitPriceFor({ ...part, sellingPrice: part.sellingPrice ?? null }, { wholesaleClient: isWholesale(selectedSourceKey), units: unitsOfItem(lines, part.id) }) : null;
  }

  const validItems = useMemo(
    () => lines.filter((item) => item.description.trim() && item.quantity > 0 && item.unitPrice >= 0),
    [lines],
  );
  const subtotal = lines.reduce((sum, item) => sum + commercialLineTotal(item, canOverrideDiscount), 0);
  const taxRate = taxEnabled ? Math.max(0, Number(selectedTax?.taxRate ?? 0)) : 0;
  // Preview VAT per product so it matches what the server saves: exempt products
  // are taxed at 0, others at their own rate, falling back to the chosen rate.
  const taxAmount = taxEnabled
    ? lines.reduce((sum, item) => {
        const part = item.partId ? parts.find((p) => p.id === item.partId) : undefined;
        const lineRate = part ? (part.taxable === false ? 0 : part.taxRate ?? taxRate) : taxRate;
        return sum + commercialLineTotal(item, canOverrideDiscount) * (Math.max(0, lineRate) / 100);
      }, 0)
    : 0;
  const totalAmount = subtotal + taxAmount;

  function formatAmount(value: number) {
    const isZeroDecimal = new Set(["UGX", "JPY", "KRW"]).has(docCurrency);
    return `${docCurrency} ${value.toLocaleString("en-US", { minimumFractionDigits: isZeroDecimal ? 0 : 2, maximumFractionDigits: isZeroDecimal ? 0 : 2 })}`;
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (customerMode === "existing" && !selectedSource) {
      setError("Choose who the quotation is for.");
      return;
    }
    if (customerMode === "new" && (!newClient.fullName.trim() || !newClient.phone.trim())) {
      setError("Type the new client's name and phone number.");
      return;
    }
    if (validItems.length === 0) {
      setError("Add at least one item with a name, how many and a price.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const response = await fetch("/api/quotations", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            leadId: customerMode === "existing" && selectedSource?.kind === "lead" ? selectedSource.id : undefined,
            clientId: customerMode === "existing" && selectedSource?.kind === "client" ? selectedSource.id : undefined,
            newClient: customerMode === "new" ? newClient : undefined,
            issueDate: issueDate || undefined,
            validUntil: validUntil || undefined,
            notes: notes || undefined,
            salesPersonId: salesPersonId || undefined,
            currency: docCurrency,
            exchangeRate: isForeign ? exchangeRate : undefined,
            taxApplicable: taxEnabled,
            taxRate,
            taxLabel: taxEnabled ? selectedTax?.taxLabel : undefined,
            items: serialize((item) => ({
              partId: item.partId || null,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: canOverrideDiscount ? item.discount : 0,
            })).filter((item) => item.description.trim() && item.quantity > 0 && item.unitPrice >= 0),
          }),
        });
        const result = await response.json().catch(() => null) as { id?: string; href?: string; error?: string } | null;
        if (!response.ok) {
          throw new Error(result?.error ?? "Failed to create quotation");
        }
        const href = result?.href ?? (result?.id ? `/documents/quotations/${result.id}` : "/documents/quotations");
        router.push(href);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create quotation");
      }
    });
  }

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const label = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
  const star = <span className="text-red-600 dark:text-red-400" aria-hidden> *</span>;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">{error}</div>
      ) : null}

      <section className={`${cardClass} p-4`}>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="min-w-0 sm:col-span-2">
            <div className="flex items-baseline justify-between gap-2">
              {selectedSource || customerMode === "new" ? (
                <span className={label}>Customer{star}</span>
              ) : (
                <label htmlFor="quote-customer" className={label}>Customer{star}</label>
              )}
              {(selectedSource || customerMode === "new") ? (
                <button
                  type="button"
                  onClick={() => { chooseSource(""); setCustomerMode("existing"); }}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Change
                </button>
              ) : null}
            </div>

            {selectedSource ? (
              /* An existing customer is chosen */
              <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[0.8125rem] font-bold text-[var(--ink)]">{selectedSource.title}</p>
                    <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{selectedSource.meta || selectedSource.detail || ""}</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-[var(--line)] px-2 py-0.5 text-[0.625rem] font-bold text-[var(--ink-muted)]">{selectedSource.badge}</span>
                </div>
              </div>
            ) : customerMode === "new" ? (
              /* Creating a new customer: the name is filled in from what was typed */
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--line)] p-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="quote-new-name" className={label}>Name{star}</label>
                  <input
                    id="quote-new-name"
                    value={newClient.fullName}
                    onChange={(event) => setNewClient((prev) => ({ ...prev, fullName: event.target.value }))}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="quote-new-phone" className={label}>Phone{star}</label>
                  <input
                    id="quote-new-phone"
                    value={newClient.phone}
                    onChange={(event) => setNewClient((prev) => ({ ...prev, phone: event.target.value }))}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="quote-new-email" className={label}>Email</label>
                  <input
                    id="quote-new-email"
                    value={newClient.email}
                    onChange={(event) => setNewClient((prev) => ({ ...prev, email: event.target.value }))}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="quote-new-company" className={label}>Company</label>
                  <input
                    id="quote-new-company"
                    value={newClient.organization}
                    onChange={(event) => setNewClient((prev) => ({ ...prev, organization: event.target.value }))}
                    className={field}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="quote-new-address" className={label}>Address</label>
                  <input
                    id="quote-new-address"
                    value={newClient.address}
                    onChange={(event) => setNewClient((prev) => ({ ...prev, address: event.target.value }))}
                    className={field}
                  />
                </div>
              </div>
            ) : (
              /* One box finds an existing customer or starts a new one */
              <div className="space-y-2">
                <input
                  id="quote-customer"
                  value={sourceQuery}
                  onChange={(event) => setSourceQuery(event.target.value)}
                  placeholder="Name, phone or company"
                  autoComplete="off"
                  className={field}
                />
                {sourceQuery.trim() ? (
                  <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                    {filteredSources.slice(0, 8).map((source) => (
                      <button
                        key={source.key}
                        type="button"
                        onClick={() => chooseSource(source.key)}
                        className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-left transition hover:border-[var(--accent)]/40"
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-[0.8125rem] font-bold text-[var(--ink)]">{source.title}</span>
                            <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">{source.meta || source.detail}</span>
                          </span>
                          <span className="shrink-0 rounded-full border border-[var(--line)] px-2 py-0.5 text-[0.625rem] font-bold text-[var(--ink-muted)]">{source.badge}</span>
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => { chooseSource(""); setNewClient((prev) => ({ ...prev, fullName: sourceQuery.trim() })); setCustomerMode("new"); }}
                      className="flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--line)] px-3 py-2 text-left transition hover:bg-[var(--panel-strong)]"
                    >
                      <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-[var(--ink)]">Add a new client called <span className="text-[var(--ink-muted)]">&ldquo;{sourceQuery.trim()}&rdquo;</span></span>
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="min-w-0">
            <label htmlFor="quote-issue-date" className={label}>Date on it</label>
            <input id="quote-issue-date" name="issueDate" type="date" max={eatDateKey()} value={issueDate} onChange={(event) => setIssueDate(event.target.value)} className={field} />
          </div>
          <div className="min-w-0">
            <label htmlFor="quote-valid-until" className={label}>Good until</label>
            <input id="quote-valid-until" name="validUntil" type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} className={field} />
          </div>
          {salesPeople && salesPeople.length > 0 ? (
            <div className="min-w-0">
              <label htmlFor="quote-sales-person" className={label}>Salesperson</label>
              <select id="quote-sales-person" value={salesPersonId} onChange={(event) => setSalesPersonId(event.target.value)} className={field}>
                {salesPeople.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          ) : null}
          {/* One rule with the invoice form: a choice only when the business
              keeps more than one currency (Settings), never the whole list. */}
          {currencies && currencies.length > 1 ? (
          <div className="min-w-0">
            <label htmlFor="quote-currency" className={label}>Currency</label>
            <select
              id="quote-currency"
              value={docCurrency}
              onChange={(e) => setDocCurrency(e.target.value)}
              className={field}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>{c}{c === currency ? " (your books)" : ""}</option>
              ))}
            </select>
          </div>
          ) : null}
          {/* Required for a foreign quote, because a document that cannot
              be converted is scored as zero in every total that matters,
              and the rate is fixed here so the shilling value of this quote
              is what was agreed, not what the market does later. */}
          {isForeign ? (
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="quote-exchange-rate" className={label}>How many {currency} for 1 {docCurrency}{star}</label>
              <input
                id="quote-exchange-rate"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                inputMode="decimal"
                className={field}
              />
            </div>
          ) : null}
        </div>
      </section>

      {priceList.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="quote-price-list" className="text-[0.8125rem] font-semibold text-[var(--ink)]">Add from your price list</label>
          <select
            id="quote-price-list"
            value=""
            onChange={(e) => addFromPriceList(e.target.value)}
            className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]"
          >
            <option value="">Choose a service or kit</option>
            {priceList.map((e) => (
              <option key={e.id} value={e.id}>{e.kind === "KIT" ? `${e.name} (kit)` : e.name}</option>
            ))}
          </select>
        </div>
      ) : null}

      <CommercialLineItemsEditor
        items={lines}
        parts={parts}
        canOverrideDiscount={canOverrideDiscount}
        formatAmount={formatAmount}
        onAddLine={addLine}
        onRemoveLine={removeLine}
        onUpdateLine={changeLine}
        lowestPriceFor={lowestPriceFor}
        onSelectPart={selectPart}
      />

      {/* One shape with the invoice form (design review Z4a): tax sits
          beside the totals, notes are in view, not behind "More". */}
      <section className={`${cardClass} grid gap-4 p-4 sm:grid-cols-2`}>
        <div className="space-y-2">
          <TaxToggleField
            enabled={taxEnabled}
            onChange={setTaxEnabled}
            label="Add tax"
            checkboxPosition="leading"
            className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--ink)]"
          />
          {taxEnabled ? (
            <div>
              <label htmlFor="quote-tax-rate" className={label}>Tax rate</label>
              <select
                id="quote-tax-rate"
                value={selectedTaxKey}
                onChange={(event) => setSelectedTaxKey(event.target.value)}
                className={field}
              >
                {taxOptions.map((option) => (
                  <option key={option.key} value={option.key}>{option.label}</option>
                ))}
              </select>
            </div>
          ) : null}
          {canEditTaxRates ? <Link href="/finance/tax-rates" className="inline-block text-xs font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">Change tax rates</Link> : null}
        </div>
        <LineItemTotals
          currency={docCurrency}
          formatMoney={formatAmount}
          subtotal={subtotal}
          taxLabel={taxEnabled ? `${selectedTax?.taxLabel ?? "Tax"} (${taxRate}%)` : "Tax"}
          taxAmount={taxAmount}
          total={totalAmount}
        />
      </section>

      <section className={`${cardClass} p-4`}>
        <label htmlFor="quote-notes" className={label}>Notes</label>
        <textarea id="quote-notes" name="notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} className={field} />
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={isPending} className="btn-premium rounded-lg px-6 py-2.5 text-[0.8125rem] font-bold disabled:opacity-60">
          {isPending ? "Saving..." : "Save quotation"}
        </button>
        {/* In the dialog its header holds the one Cancel. */}
        {showCancel ? (
          <button type="button" onClick={() => router.back()} className="btn-premium-secondary rounded-lg px-4 py-2.5 text-[0.8125rem] font-medium">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
