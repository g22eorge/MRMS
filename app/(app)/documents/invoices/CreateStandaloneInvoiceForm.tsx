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
import { priceCameFromProduct, priceInDocCurrency, reconvertProductLines, type ProductPriceMarks } from "@/lib/forms/product-price-conversion";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { useCreditStanding } from "@/hooks/useCreditStanding";
import { creditLimitMessage, positionAfter } from "@/lib/commercial/credit-words";
import { unitPriceFor, unitsOfItem } from "@/lib/inventory/item-price";
import { eatDateKey } from "@/lib/date-eat";
import { findLineWithoutSource, lineWithoutSourceMessage } from "@/lib/commercial/invoice-type";

type PartOption = {
  id: string;
  sku: string;
  name: string;
  unitCost?: number | null;
  sellingPrice?: number | null;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
  trackSerials?: boolean;
  /** Stock units in one sold. */
  saleUomFactor?: number | null;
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
    wholesale?: boolean;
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
      serials?: string[];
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
  /** May let a client go over their credit limit. */
  canAllowCredit?: boolean;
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
  submitLabel = "Save invoice",
  canRenameCustomer,
  customerFixed,
  customerNamePlaceholder,
  purchaseHref,
  tracksStock = false,
  canAddItems = false,
  canAllowCredit = false,
  salesPeople,
  defaultSalesPersonId,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [allowOver, setAllowOver] = useState(false);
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

  const wholesaleClient = customer.mode === "existing" && Boolean(clients.find((c) => c.id === customer.selectedClientId)?.wholesale);

  // What one costs this client at this quantity (lib/inventory/item-price.ts).
  function homePriceOf(part: PartOption | undefined, inLines: typeof lines, wholesale: boolean) {
    if (!part) return 0;
    return unitPriceFor({ ...part, sellingPrice: part.sellingPrice ?? null }, { wholesaleClient: wholesale, units: unitsOfItem(inLines, part.id) }) ?? part.unitCost ?? 0;
  }

  // The client or a quantity changed: prices that came from an item follow the rule.
  function reprice(nextLines: typeof lines, wholesale: boolean) {
    const nextMarks = { ...priceMarks };
    setLines(nextLines.map((line) => {
      const mark = priceMarks[line.key];
      if (!priceCameFromProduct(line, mark)) return line;
      const homePrice = homePriceOf(partsList.find((p) => p.id === line.partId), nextLines, wholesale);
      const price = toDocPrice(homePrice);
      nextMarks[line.key] = { ...mark, homePrice, price };
      return price === line.unitPrice ? line : { ...line, unitPrice: price };
    }));
    setPriceMarks(nextMarks);
  }

  function changeLine(key: number, patch: Partial<(typeof lines)[number]>) {
    if (patch.quantity === undefined && patch.partId === undefined) return updateLine(key, patch);
    reprice(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)), wholesaleClient);
  }

  function chooseClient(clientId: string) {
    customer.setSelectedClientId(clientId);
    setAllowOver(false);
    reprice(lines, Boolean(clients.find((c) => c.id === clientId)?.wholesale));
  }

  function selectPart(key: number, partId: string, partObj?: PartOption) {
    const part = partObj ?? partsList.find((item) => item.id === partId);
    const nextLines = lines.map((line) => (line.key === key ? { ...line, partId, description: part ? part.name : "", serials: [] } : line));
    const homePrice = homePriceOf(part, nextLines, wholesaleClient);
    const price = toDocPrice(homePrice);
    setLines(nextLines.map((line) => (line.key === key ? { ...line, unitPrice: price } : line)));
    setPriceMarks((prev) => ({ ...prev, [key]: { partId, homePrice, price } }));
  }

  // The minimum shown under a price, in the invoice's own currency. With no
  // rate yet there is nothing to compare, so none is shown until one is typed;
  // a line already on a saved invoice keeps the price it was accepted at. The
  // server checks either way.
  function lowestPriceFor(line: (typeof lines)[number]) {
    if (!line.partId || (isForeign && !(rateNumber > 0))) return null;
    if (editInvoiceId && priceMarks[line.key]?.partId !== line.partId) return null;
    const part = partsList.find((p) => p.id === line.partId);
    if (!part || (part.sellingPrice == null && part.wholesalePrice == null)) return null;
    return toDocPrice(homePriceOf(part, lines, wholesaleClient));
  }

  const withSerials = lines.flatMap((line) => {
    const part = line.partId ? partsList.find((p) => p.id === line.partId) : undefined;
    return part?.trackSerials ? [{ line, units: Math.max(0, line.quantity * (part.saleUomFactor ?? 1)) }] : [];
  });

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

  // An invoice being edited is checked when it is saved: part of it may be paid.
  const standing = useCreditStanding(customer.mode === "existing" ? customer.selectedClientId || null : null, editInvoiceId);
  const afterThis = standing && (!isForeign || rateNumber > 0) ? positionAfter(standing, totalAmount * (isForeign ? rateNumber : 1)) : null;
  // What is already paid on an invoice being edited is not known here, so only
  // the administrator's box is offered then; saving does the exact sum.
  const overLimit = editInvoiceId ? null : afterThis;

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
    if (overLimit && !allowOver) {
      event.preventDefault();
      setError(creditLimitMessage(overLimit, homeCurrency));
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
    serials: item.serials ?? [],
  })).filter((item) => item.description.trim() && item.quantity > 0 && item.unitPrice >= 0);

  // One shape with the quotation form (design review Z4a): who and when,
  // the lines, the totals with tax beside them, then notes and save.
  const label = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
  const star = <span className="text-red-600 dark:text-red-400" aria-hidden> *</span>;
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

  return (
    <form action={action} onSubmit={validateSubmit} className="space-y-4">
        {error ? (
          <div ref={(el) => el?.scrollIntoView({ block: "nearest" })} role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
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


        <section className={`${cardClass} p-4`}>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <div className="min-w-0 sm:col-span-2">
              {customerFixed ? (
                <>
                  <p className={label}>Customer</p>
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
                    <p className="truncate text-[0.8125rem] font-bold text-[var(--ink)]">{initialData?.customerName || customerNamePlaceholder}</p>
                    <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{customerFixed}</p>
                  </div>
                </>
              ) : (
                <CustomerPicker
                  clients={clients}
                  mode={customer.mode}
                  onModeChange={customer.setMode}
                  query={customer.query}
                  onQueryChange={customer.setQuery}
                  selectedClientId={customer.selectedClientId}
                  onSelectClient={chooseClient}
                  newClient={customer.newClient}
                  onNewClientChange={customer.patchNewClient}
                />
              )}
            </div>
            <div className="min-w-0">
              <label htmlFor="invoice-issue-date" className={label}>Issue date</label>
              <input id="invoice-issue-date" name="issueDate" type="date" max={eatDateKey()} defaultValue={initialData?.issueDate ?? eatDateKey()} className={field} />
            </div>
            <div className="min-w-0">
              <label htmlFor="invoice-due-date" className={label}>Due date</label>
              <input id="invoice-due-date" name="dueDate" type="date" defaultValue={initialData?.dueDate ?? ""} className={field} />
            </div>
            {salesPeople && salesPeople.length > 0 ? (
              <div className="min-w-0">
                <label htmlFor="invoice-sales-person" className={label}>Salesperson</label>
                <select id="invoice-sales-person" name="salesPersonId" defaultValue={initialData?.salesPersonId ?? defaultSalesPersonId ?? ""} className={field}>
                  {salesPeople.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            ) : null}
            {currencyChoices ? (
              <div className="min-w-0">
                <label htmlFor="invoice-currency" className={label}>Currency</label>
                <select
                  id="invoice-currency"
                  value={docCurrency}
                  onChange={(event) => {
                    setDocCurrency(event.target.value);
                    convertProductPricesFor(event.target.value, exchangeRate);
                  }}
                  className={field}
                >
                  {currencyChoices.map((code) => (
                    <option key={code} value={code}>{code}{code === homeCurrency ? " (your books)" : ""}</option>
                  ))}
                </select>
              </div>
            ) : null}
            {isForeign ? (
              <div className="min-w-0 sm:col-span-2">
                <label htmlFor="invoice-exchange-rate" className={label}>How many {homeCurrency} for 1 {currency}{star}</label>
                <input
                  id="invoice-exchange-rate"
                  value={exchangeRate}
                  onChange={(event) => {
                    setExchangeRate(event.target.value);
                    convertProductPricesFor(currency, event.target.value);
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  className={field}
                />
              </div>
            ) : null}
          </div>
        </section>

        <CommercialLineItemsEditor
          items={lines}
          parts={partsList}
          lowestPriceFor={lowestPriceFor}
          canOverrideDiscount={canOverrideDiscount}
          formatAmount={formatAmount}
          onAddLine={addLine}
          onRemoveLine={removeLine}
          onUpdateLine={changeLine}
          onSelectPart={selectPart}
          onCreatePart={!canAddItems || (tracksStock && purchaseHref) ? undefined : handleCreatePart}
          askService={tracksStock}
          purchaseHref={tracksStock ? purchaseHref : null}
          onOpenPurchase={() => { wentToPurchase.current = true; }}
        />

        {withSerials.length ? (
          <section className={`${cardClass} grid gap-4 p-4 sm:grid-cols-2`}>
            {withSerials.map(({ line, units }) => (
              <SerialsBox
                key={`${line.key}-${line.partId}`}
                units={units}
                from={{ partId: line.partId }}
                label={`Serial numbers, ${line.description}`}
                value={line.serials}
                onChange={(serials) => updateLine(line.key, { serials })}
                inputClass={field}
              />
            ))}
          </section>
        ) : null}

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
                <label htmlFor="invoice-tax-rate" className={label}>Tax rate</label>
                <select id="invoice-tax-rate" value={selectedTaxKey} onChange={(event) => setSelectedTaxKey(event.target.value)} className={field}>
                  {taxOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                </select>
              </div>
            ) : null}
          </div>
          <LineItemTotals
            currency={currency}
            formatMoney={formatAmount}
            subtotal={subtotal}
            taxLabel={taxEnabled ? `${selectedTax?.taxLabel ?? "Tax"} (${taxRate}%)` : "Tax"}
            taxAmount={taxAmount}
            total={totalAmount}
          />
        </section>

        <section className={`${cardClass} grid gap-3 p-4 sm:grid-cols-2`}>
          <div className="min-w-0 sm:col-span-2">
            <label htmlFor="invoice-subject" className={label}>Subject</label>
            <input id="invoice-subject" name="subject" defaultValue={initialData?.subject ?? ""} className={field} />
          </div>
          {editInvoiceId && canRenameCustomer ? (
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="invoice-customer-name" className={label}>Customer name on invoice</label>
              <input
                id="invoice-customer-name"
                name="customerName"
                maxLength={120}
                defaultValue={initialData?.customerName ?? ""}
                placeholder={customerNamePlaceholder || "Client's name"}
                className={field}
              />
            </div>
          ) : null}
          <div className="min-w-0 sm:col-span-2">
            <label htmlFor="invoice-notes" className={label}>Notes</label>
            <textarea id="invoice-notes" name="notes" rows={3} defaultValue={initialData?.notes ?? ""} className={field} />
          </div>
        </section>

        {overLimit || (afterThis && canAllowCredit) ? (
          <div className="space-y-2 text-[0.8125rem] text-[var(--ink)]">
            {overLimit ? <p className="text-red-600 dark:text-red-400">{creditLimitMessage(overLimit, homeCurrency)}</p> : null}
            {canAllowCredit ? (
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" name="allowOverCredit" value="1" checked={allowOver} onChange={(event) => setAllowOver(event.target.checked)} />
                Allow going over the credit limit
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingLabel="Saving…" className="px-6 font-bold">{submitLabel}</SubmitButton>
        </div>
      </form>
  );
}
