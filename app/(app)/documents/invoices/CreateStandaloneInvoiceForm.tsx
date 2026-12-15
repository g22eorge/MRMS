"use client";

import { useMemo, useRef, useState, type FormEvent, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { LeadOption, JobOption } from "./InvoiceCreateDialog";

import {
  CommercialLineItemsEditor,
  CustomerPicker,
  LineItemTotals,
  TaxToggleField,
  useCustomerPicker,
} from "@/components/forms";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { commercialLineTotal, emptyCommercialLineItem } from "@/lib/forms/line-items";
import { priceInDocCurrency, reconvertProductLines, type ProductPriceMarks } from "@/lib/forms/product-price-conversion";
import { eatDateKey } from "@/lib/date-eat";
import { findLineWithoutSource, lineWithoutSourceMessage } from "@/lib/commercial/invoice-type";

type PartOption = {
  id: string;
  sku: string;
  name: string;
  unitCost?: number | null;
  sellingPrice?: number | null;
  taxable?: boolean;
  taxRate?: number | null;
  qtyOnHand?: number;
};

type TaxRateOption = {
  id: string;
  name: string;
  code: string;
  rate: number;
  isDefault: boolean;
};

type Props = {
  action: (formData: FormData) => Promise<void>;
  clients: Array<{
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    organization: string | null;
    address: string | null;
  }>;
  parts: PartOption[];
  taxRates: TaxRateOption[];
  currency: string;
  /** Currencies the business uses, home currency first. One entry means no choice is shown. */
  currencies?: string[];
  canOverrideDiscount: boolean;
  defaultTaxApplicable: boolean;
  defaultTaxRate: number;
  defaultTaxLabel: string;
  // Declared and forwarded by InvoiceCreateDialog but not read here — typed
  // rather than deleted, because this file's twin lost a working feature to a
  // cleanup that removed something equally unused-looking. Shared with the
  // dialog so the two cannot drift.
  leads?: LeadOption[];
  jobs?: JobOption[];
  /** People the sale can be credited to; no list, no picker. */
  salesPeople?: Array<{ id: string; name: string }>;
  /** Who is picked on a new invoice: the person raising it. */
  defaultSalesPersonId?: string;
  initialData?: {
    salesPersonId?: string;
    clientId?: string;
    customerName?: string;
    subject?: string;
    issueDate?: string;
    dueDate?: string;
    notes?: string;
    taxEnabled?: boolean;
    taxRate?: number;
    taxLabel?: string;
    lines?: Array<{
      partId?: string | null;
      isService?: boolean;
      description?: string;
      quantity?: number;
      unitPrice?: number;
      discount?: number;
    }>;
  };
  submitLabel?: string;
  editInvoiceId?: string;
  /** Admins editing an invoice may change the customer name printed on it. */
  canRenameCustomer?: boolean;
  /** Where to record the purchase of an item not in stock, for those who may. */
  purchaseHref?: string | null;
  /** Goods are picked from stock; false where the business keeps none. */
  tracksStock?: boolean;
  /** May add stock items. */
  canAddItems?: boolean;
  /** Why the customer cannot be changed; none when it can. */
  customerFixed?: string | null;
  customerNamePlaceholder?: string;
};

export function CreateStandaloneInvoiceForm({
  action,
  clients,
  parts,
  taxRates,
  currency: homeCurrency,
  currencies,
  canOverrideDiscount,
  defaultTaxApplicable,
  defaultTaxRate,
  defaultTaxLabel,
  initialData,
  editInvoiceId,
  submitLabel = "Create Invoice",
  canRenameCustomer,
  customerFixed,
  customerNamePlaceholder,
  purchaseHref,
  tracksStock = false,
  canAddItems = false,
  salesPeople,
  defaultSalesPersonId,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const customer = useCustomerPicker(clients);
  const { lines, setLines, addLine, removeLine, updateLine, serialize, replaceLines } = useLineItemsState(emptyCommercialLineItem);
  // Which lines had their price filled in from a product, so those prices can
  // be converted again when the currency or the rate changes.
  const [priceMarks, setPriceMarks] = useState<ProductPriceMarks>({});
  const [taxEnabled, setTaxEnabled] = useState(initialData?.taxEnabled ?? defaultTaxApplicable);
  // Items added from this form, on top of the stock the page was given: the
  // page's list is read again when the person comes back from recording a purchase.
  const [createdParts, setCreatedParts] = useState<PartOption[]>([]);
  const partsList = useMemo(
    () => [...parts, ...createdParts.filter((made) => !parts.some((part) => part.id === made.id))],
    [parts, createdParts],
  );
  const router = useRouter();
  const wentToPurchase = useRef(false);
  useEffect(() => {
    const back = () => {
      if (wentToPurchase.current) router.refresh();
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [router]);
  // An invoice may be raised in another currency the business uses. An edit
  // keeps the currency the invoice already has.
  const currencyChoices = !editInvoiceId && currencies && currencies.length > 1 ? currencies : null;
  const [docCurrency, setDocCurrency] = useState(homeCurrency);
  const [exchangeRate, setExchangeRate] = useState("");
  const currency = currencyChoices ? docCurrency : homeCurrency;
  const isForeign = currency !== homeCurrency;
  const parseRate = (text: string) => Number(text.replace(/,/g, ""));
  const rateNumber = parseRate(exchangeRate);

  // The currency or the rate changed: product prices follow, whatever order
  // the form was filled in. A price typed by hand stays as typed.
  function convertProductPricesFor(nextCurrency: string, nextRateText: string) {
    const result = reconvertProductLines(lines, priceMarks, {
      homeCurrency,
      currency: nextCurrency,
      rate: parseRate(nextRateText),
    });
    if (!result.changed) return;
    setLines(result.lines);
    setPriceMarks(result.marks);
  }

  // Seed from initialData when available (edit mode)
  useEffect(() => {
    if (initialData?.clientId) customer.setSelectedClientId(initialData.clientId);
  }, [initialData?.clientId]);

  useEffect(() => {
    if (initialData?.lines?.length) {
      // @ts-ignore - seeded from edit-initialData (optional fields coerced)
      replaceLines(initialData.lines.map((line) => ({
        ...emptyCommercialLineItem,
        ...line,
      })));
    }
  }, []);

  async function handleCreatePart(data: { sku: string; name: string; unitCost?: number | null; qtyOnHand?: number }) {
    const res = await fetch("/api/parts/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("Failed to create part");
    const newPart = (await res.json()) as PartOption;
    setCreatedParts((prev) => [...prev, newPart]);
    return newPart;
  }

  const initialTaxKey = taxRates.find((rate) => rate.isDefault)?.id
    ? `rate:${taxRates.find((rate) => rate.isDefault)?.id}`
    : taxRates[0]?.id
    ? taxRates[0].id
    : "branding";
  const [selectedTaxKey, setSelectedTaxKey] = useState(initialTaxKey);

  const taxOptions = useMemo(() => {
    const rates = taxRates.map((rate) => ({
      key: `rate:${rate.id}`,
      label: `${rate.code} - ${rate.rate}%`,
      taxLabel: rate.code,
      taxRate: rate.rate,
    }));
    if (rates.length) return rates;
    return [
      {
        key: "branding",
        label: `${defaultTaxLabel || "VAT"} - ${Number(defaultTaxRate) || 0}%`,
        taxLabel: defaultTaxLabel || "VAT",
        taxRate: Number(defaultTaxRate) || 0,
      },
    ];
  }, [defaultTaxLabel, defaultTaxRate, taxRates]);
  const selectedTax = taxOptions.find((option) => option.key === selectedTaxKey) ?? taxOptions[0];

  // Product prices are kept in the home currency. On an invoice in another
  // currency they are converted at the rate typed in, rounded up so the line
  // never falls below the product's minimum.
  function toDocPrice(homePrice: number) {
    return priceInDocCurrency(homePrice, { homeCurrency, currency, rate: rateNumber });
  }

  function selectPart(key: number, partId: string, partObj?: PartOption) {
    const part = partObj ?? partsList.find((item) => item.id === partId);
    const homePrice = part?.sellingPrice ?? part?.unitCost ?? 0;
    const price = toDocPrice(homePrice);
    updateLine(key, {
      partId,
      description: part ? part.name : "",
      unitPrice: price,
    });
    setPriceMarks((prev) => ({ ...prev, [key]: { partId, homePrice, price } }));
  }

  // The minimum shown under a price is the product's selling price in the
  // invoice's own currency. With no rate yet there is nothing to compare, so
  // no minimum is shown until one is typed; the server checks either way.
  const editorParts = partsList.map((part) => ({
    ...part,
    sellingPrice:
      part.sellingPrice == null ? part.sellingPrice : isForeign ? (rateNumber > 0 ? toDocPrice(part.sellingPrice) : null) : part.sellingPrice,
  }));

  const subtotal = lines.reduce((sum, item) => sum + commercialLineTotal(item, canOverrideDiscount), 0);
  const taxRate = taxEnabled ? Math.max(0, Number(selectedTax?.taxRate ?? 0)) : 0;
  // Preview VAT per product so it matches what the server saves: exempt products
  // are taxed at 0, others at their own rate, falling back to the chosen rate.
  const taxAmount = taxEnabled
    ? lines.reduce((sum, item) => {
        const part = item.partId ? partsList.find((p) => p.id === item.partId) : undefined;
        const lineRate = part ? (part.taxable === false ? 0 : part.taxRate ?? taxRate) : taxRate;
        return sum + commercialLineTotal(item, canOverrideDiscount) * (Math.max(0, lineRate) / 100);
      }, 0)
    : 0;
  const totalAmount = subtotal + taxAmount;

  function formatAmount(value: number) {
    const zeroDecimal = new Set(["UGX", "JPY", "KRW"]).has(currency);
    return `${currency} ${value.toLocaleString("en-US", {
      minimumFractionDigits: zeroDecimal ? 0 : 2,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    })}`;
  }

  function validateSubmit(event: FormEvent<HTMLFormElement>) {
    if (customer.mode === "existing" && !customer.selectedClient) {
      event.preventDefault();
      setError("Select a client or switch to new client.");
      return;
    }
    if (customer.mode === "new" && (!customer.newClient.fullName.trim() || !customer.newClient.phone.trim())) {
      event.preventDefault();
      setError("Enter the new client's name and phone number.");
      return;
    }
    const validItems = lines.filter((item) => item.description.trim() && item.quantity > 0 && item.unitPrice >= 0);
    if (!validItems.length) {
      event.preventDefault();
      setError("Add at least one product or service line.");
      return;
    }
    const unsourced = tracksStock ? findLineWithoutSource(validItems) : undefined;
    if (unsourced) {
      event.preventDefault();
      setError(lineWithoutSourceMessage(unsourced.description));
      return;
    }
    // An edit may already hold the stock it sold; the server works that out.
    const outOfStock = editInvoiceId ? undefined : validItems
      .map((item) => partsList.find((part) => part.id === item.partId))
      .find((part) => part?.qtyOnHand != null && part.qtyOnHand <= 0);
    if (outOfStock) {
      event.preventDefault();
      setError(`${outOfStock.name} is not in stock.${purchaseHref ? " Record the purchase first." : ""}`);
      return;
    }
    if (isForeign && !(rateNumber > 0)) {
      event.preventDefault();
      setError(`Enter how many ${homeCurrency} there are for 1 ${currency}.`);
      return;
    }
    setError(null);
  }

  const serializedItems = serialize((item) => ({
    partId: item.partId || null,
    isService: !item.partId && item.isService === true,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    discount: canOverrideDiscount ? item.discount : 0,
  })).filter((item) => item.description.trim() && item.quantity > 0 && item.unitPrice >= 0);

  return (
  <section className="overflow-hidden rounded-xl bg-[var(--panel)]">
    <form action={action} onSubmit={validateSubmit} className="max-h-[calc(100vh-120px)] overflow-y-auto" style={{ height: "calc(100vh - 160px)" }}>
        {error ? (
          <div ref={(el) => el?.scrollIntoView({ block: "nearest" })} role="alert" className="mx-4 mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-400">
            {error}
          </div>
        ) : null}

        {editInvoiceId ? <input type="hidden" name="invoiceId" value={editInvoiceId} /> : null}
        <input type="hidden" name="clientId" value={customer.mode === "existing" ? customer.selectedClient?.id ?? "" : ""} />
        <input type="hidden" name="newClientFullName" value={customer.mode === "new" ? customer.newClient.fullName : ""} />
        <input type="hidden" name="newClientPhone" value={customer.mode === "new" ? customer.newClient.phone : ""} />
        <input type="hidden" name="newClientEmail" value={customer.mode === "new" ? customer.newClient.email : ""} />
        <input type="hidden" name="newClientOrganization" value={customer.mode === "new" ? customer.newClient.organization : ""} />
        <input type="hidden" name="newClientAddress" value={customer.mode === "new" ? customer.newClient.address : ""} />
        <input type="hidden" name="items" value={JSON.stringify(serializedItems)} />
        <input type="hidden" name="taxApplicable" value={taxEnabled ? "1" : "0"} />
        <input type="hidden" name="taxRate" value={taxRate} />
        <input type="hidden" name="taxLabel" value={taxEnabled ? selectedTax?.taxLabel ?? "Tax" : ""} />
        <input type="hidden" name="currency" value={currency} />
        <input type="hidden" name="exchangeRate" value={isForeign ? exchangeRate : ""} />

        <div className="grid grid-cols-1 min-[900px]:grid-cols-[1fr_260px]">
          <div className="divide-y divide-[var(--line)]">
            <div className="p-4">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[0.625rem] font-bold text-[var(--ink-muted)]">Issue date
                  <input name="issueDate" type="date" aria-label="Issue date" max={eatDateKey()} defaultValue={initialData?.issueDate ?? eatDateKey()} className="mt-0.5 h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
                </label>
                <label className="text-[0.625rem] font-bold text-[var(--ink-muted)]">Due date
                  <input name="dueDate" type="date" aria-label="Due date" defaultValue={initialData?.dueDate ?? ""} className="mt-0.5 h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
                </label>
              </div>
              {currencyChoices ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="text-[0.625rem] font-bold text-[var(--ink-muted)]">Currency
                    <select
                      aria-label="Currency"
                      value={docCurrency}
                      onChange={(event) => {
                        setDocCurrency(event.target.value);
                        convertProductPricesFor(event.target.value, exchangeRate);
                      }}
                      className="mt-0.5 h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50"
                    >
                      {currencyChoices.map((code) => (
                        <option key={code} value={code}>{code}{code === homeCurrency ? " (your books)" : ""}</option>
                      ))}
                    </select>
                  </label>
                  {isForeign ? (
                    <label className="text-[0.625rem] font-bold text-[var(--ink-muted)]">How many {homeCurrency} for 1 {currency} *
                      <input
                        aria-label={`How many ${homeCurrency} for 1 ${currency}`}
                        value={exchangeRate}
                        onChange={(event) => {
                          setExchangeRate(event.target.value);
                          convertProductPricesFor(currency, event.target.value);
                        }}
                        inputMode="decimal"
                        autoComplete="off"
                        className="mt-0.5 h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="p-4">
              {customerFixed ? (
                <div className="text-sm">
                  <p className="font-semibold text-[var(--ink)]">{initialData?.customerName || customerNamePlaceholder}</p>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">{customerFixed}</p>
                </div>
              ) : (
              <CustomerPicker
                clients={clients}
                mode={customer.mode}
                onModeChange={customer.setMode}
                query={customer.query}
                onQueryChange={customer.setQuery}
                selectedClientId={customer.selectedClientId}
                onSelectClient={customer.setSelectedClientId}
                newClient={customer.newClient}
                onNewClientChange={customer.patchNewClient}
              />
              )}
            </div>

            <div className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Line Items</p>
              </div>
              <CommercialLineItemsEditor
                items={lines}
                parts={editorParts}
                canOverrideDiscount={canOverrideDiscount}
                formatAmount={formatAmount}
                onAddLine={addLine}
                onRemoveLine={removeLine}
                onUpdateLine={updateLine}
                onSelectPart={selectPart}
                onCreatePart={!canAddItems || (tracksStock && purchaseHref) ? undefined : handleCreatePart}
                askService={tracksStock}
                purchaseHref={tracksStock ? purchaseHref : null}
                onOpenPurchase={() => { wentToPurchase.current = true; }}
              />
            </div>

            <div className="p-4">
              <div className="grid grid-cols-2 gap-2">
        <input aria-label="Subject" name="subject" placeholder="Subject" defaultValue={initialData?.subject ?? ""} className="col-span-2 h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
        {salesPeople && salesPeople.length > 0 ? (
          <label className="col-span-2 flex flex-col gap-0.5 text-[0.75rem] text-[var(--ink-muted)]">
            Salesperson
            <select
              name="salesPersonId"
              defaultValue={initialData?.salesPersonId ?? defaultSalesPersonId ?? ""}
              className="h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
            >
              {salesPeople.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <span>Counts toward this person&apos;s target as the invoice is paid.</span>
          </label>
        ) : null}
        {editInvoiceId && canRenameCustomer ? (
          <label className="col-span-2 flex flex-col gap-0.5 text-[0.75rem] text-[var(--ink-muted)]">
            Customer name on invoice
            <input
              name="customerName"
              maxLength={120}
              defaultValue={initialData?.customerName ?? ""}
              placeholder={customerNamePlaceholder || "Client's name"}
              className="h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
            />
            <span>Changes only the name printed. Leave empty to print the client&apos;s name.</span>
          </label>
        ) : null}
        <input aria-label="Notes or payment terms" name="notes" placeholder="Notes or payment terms" defaultValue={initialData?.notes ?? ""} className="col-span-2 h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50" />
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--line)] bg-[var(--panel-strong)] p-4 min-[900px]:border-t-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Totals</p>
                <TaxToggleField enabled={taxEnabled} onChange={setTaxEnabled} label="Tax" />
              </div>
              {taxEnabled ? (
                <select value={selectedTaxKey} onChange={(event) => setSelectedTaxKey(event.target.value)} className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-sm outline-none focus:border-[var(--accent)]/50">
                  {taxOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                </select>
              ) : null}
              <LineItemTotals
                currency={currency}
                formatMoney={formatAmount}
                subtotal={subtotal}
                taxLabel={taxEnabled ? `${selectedTax?.taxLabel ?? "Tax"} (${taxRate}%)` : "Tax"}
                taxAmount={taxAmount}
                total={totalAmount}
              />
              <div className="space-y-2">
                <SubmitButton fullWidth pendingLabel="Saving…" className="font-bold">{submitLabel}</SubmitButton>
              </div>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
