"use client";

import { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { CreateStandaloneInvoiceForm } from "./CreateStandaloneInvoiceForm";

type ClientOption = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  organization: string | null;
  address: string | null;
  wholesale?: boolean;
};

export type LeadOption = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  organization: string | null;
  interest: string | null;
};

export type JobOption = {
  id: string;
  jobNumber: string;
  brand: string | null;
  model: string | null;
  client: { fullName: string; phone: string | null; address: string | null } | null;
};

type PartOption = {
  id: string;
  sku: string;
  name: string;
  unitCost?: number | null;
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
  currency: string;
  currencies?: string[];
  canOverrideDiscount: boolean;
  clients: ClientOption[];
  leads: LeadOption[];
  jobs: JobOption[];
  parts: PartOption[];
  taxRates: TaxRateOption[];
  defaultTaxApplicable: boolean;
  defaultTaxRate: number;
  defaultTaxLabel: string;
  action: (formData: FormData) => Promise<void>;
  editInvoiceId?: string;
  /** Admins may change the customer name printed on the invoice. */
  canRenameCustomer?: boolean;
  /** Why the customer cannot be changed; none when it can. */
  customerFixed?: string | null;
  /** What prints when no name is set: the client's own name. */
  customerNamePlaceholder?: string;
  /** Where to record the purchase of an item not in stock, for those who may. */
  purchaseHref?: string | null;
  /** Goods are picked from stock; false where the business keeps none. */
  tracksStock?: boolean;
  /** May add stock items. */
  canAddItems?: boolean;
  /** May let a client go over their credit limit. */
  canAllowCredit?: boolean;
  salesPeople?: Array<{ id: string; name: string }>;
  defaultSalesPersonId?: string;
  editInitialData?: {
    salesPersonId?: string;
    clientId?: string;
    customerName?: string;
    subject?: string;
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
};

export function InvoiceCreateDialog({
  currency,
  currencies,
  canOverrideDiscount,
  clients,
  leads,
  jobs,
  parts,
  taxRates,
  defaultTaxApplicable,
  defaultTaxRate,
  defaultTaxLabel,
  action,
  editInvoiceId,
  editInitialData,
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
  const [open, setOpen] = useState(Boolean(editInvoiceId));

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    const opener = () => setOpen(true);
    const closer = () => close();
    window.addEventListener("invoice-create-dialog:open", opener);
    window.addEventListener("invoice-create-dialog:close", closer);
    return () => {
      window.removeEventListener("invoice-create-dialog:open", opener);
      window.removeEventListener("invoice-create-dialog:close", closer);
    };
  }, [close]);

  if (!open || typeof document === "undefined") return null;

  // Portaled to document.body: <main> carries `fade-in`, whose `fill-mode: both`
  // leaves a transform applied permanently, making <main> the containing block
  // for position:fixed descendants. In place, this covered the content column
  // rather than the viewport.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={editInvoiceId ? "Edit invoice" : "New invoice"} className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-black/55 backdrop-blur-sm" onClick={close} />
      <div className="flex min-h-screen items-start justify-center p-4 sm:p-6">
        <div className="relative w-full max-w-[1300px] rounded-xl border border-[var(--line)] bg-[var(--panel)] shadow-2xl overflow-hidden">
          <div className="p-4 border-b border-[var(--line)] flex items-center justify-between">
            <p className="text-[0.8125rem] font-bold text-[var(--ink)]">{editInvoiceId ? "Edit invoice" : "New invoice"}</p>
            <button
              type="button"
              onClick={close}
              className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--panel-strong)]"
            >
              Cancel
            </button>
          </div>
          <div className="max-h-[80vh] overflow-y-auto p-4">
      <CreateStandaloneInvoiceForm
        action={action}
        currency={currency}
        currencies={currencies}
        canOverrideDiscount={canOverrideDiscount}
        clients={clients}
        leads={leads}
        jobs={jobs}
        parts={parts}
        taxRates={taxRates}
        defaultTaxApplicable={defaultTaxApplicable}
        defaultTaxRate={defaultTaxRate}
        defaultTaxLabel={defaultTaxLabel}
        initialData={editInitialData}
        editInvoiceId={editInvoiceId}
        canRenameCustomer={canRenameCustomer}
        customerFixed={customerFixed}
        customerNamePlaceholder={customerNamePlaceholder}
        purchaseHref={purchaseHref}
        tracksStock={tracksStock}
        canAddItems={canAddItems}
        canAllowCredit={canAllowCredit}
        salesPeople={salesPeople}
        defaultSalesPersonId={defaultSalesPersonId}
        submitLabel={editInvoiceId ? "Save changes" : "Save invoice"}
      />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function InvoiceNewButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent("invoice-create-dialog:open"))}
      className={className ?? "btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-bold"}
    >
      New invoice
    </button>
  );
}
