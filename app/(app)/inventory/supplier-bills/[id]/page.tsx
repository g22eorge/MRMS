import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { landedCost } from "@/lib/inventory/landed-cost";
import { settlementPremium } from "@/lib/currency/reference-rate";
import { formatMoney } from "@/lib/currency";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere, canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { enumLabel } from "@/lib/labels";
import { cancelSupplierBillAction, createSupplierPaymentAction, deleteSupplierBillFileAction, deleteSupplierPaymentAction, postSupplierBillAction } from "../actions";
import { billEditable, billStatusLabel, BOOKED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { creditLeft } from "@/lib/procurement/supplier-credits";
import { applySupplierCreditAction } from "../../supplier-credits/actions";
import { docNo } from "@/lib/document-number-display";
import { BillFileUpload } from "@/components/procurement/BillFileUpload";
import { BILL_FILES_PER_BILL, fileSizeLabel } from "@/lib/procurement/bill-files";

import { SubmitButton } from "@/components/ui/SubmitButton";
export const dynamic = "force-dynamic";
import { eatDateKey } from "@/lib/date-eat";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { readFailed } from "@/lib/read-failed";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const fieldLabel = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const fieldBox = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/60";

export default async function SupplierBillDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId, org } = await requireOrgSession();
  const id = await recordId("supplierBill", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  const bill = await prisma.supplierBill.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true } },
      po: { select: { id: true, reference: true } },
      grn: { select: { id: true, grnNumber: true, status: true } },
      createdBy: { select: { name: true, email: true } },
      items: { orderBy: { createdAt: "asc" } },
      payments: {
        include: { createdBy: { select: { name: true, email: true } } },
        orderBy: { paidAt: "desc" },
      },
      files: { orderBy: { uploadedAt: "asc" }, select: { id: true, fileName: true, mimeType: true, sizeBytes: true, uploadedAt: true } },
      creditUses: { orderBy: { usedAt: "desc" }, include: { credit: { select: { id: true, creditNumber: true } } } },
    },
  }).catch(readFailed("(app)/inventory/supplier-bills/[id]/page.tsx", null));
  // A bill of another branch is treated as not there (ADR-012).
  if (!bill || bill.orgId !== orgId || !canSeeBranch(user, bill.branchId)) notFound();

  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const balance = bill.totalAmount - bill.paidAmount;
  const draft = bill.status === "DRAFT";
  const payable = balance > 0 && bill.status !== "CANCELLED" && !draft;
  const editable = billEditable(bill);
  const booked = BOOKED_BILL_STATUSES.includes(bill.status);
  // Credit the supplier still holds for this business, in this bill's currency.
  const spareCredits = payable
    ? (await prisma.supplierCredit.findMany({
        where: { orgId, ...branchWhere(user), supplierId: bill.supplierId, currency: bill.currency },
        orderBy: { issuedAt: "asc" },
        select: { id: true, creditNumber: true, totalAmount: true, usedAmount: true },
      }).catch(readFailed("(app)/inventory/supplier-bills/[id]/page.tsx", []))).filter((c) => creditLeft(c) > 0)
    : [];

  // Landed cost, for pricing. The books treat a transfer charge as a finance
  // cost so that cost of sales stays the cost of the goods; pricing needs the
  // opposite view, because an item bought abroad cost the goods plus the spread
  // plus the bank's charge, and pricing off the invoice value alone sells at a
  // loss on every consignment. Computed here and never written back over a
  // stored unit cost, which would rewrite the margin on stock already sold.
  const baseCurrency = org.baseCurrency ?? "UGX";
  const feesBase = bill.payments.reduce((sum, p) => sum + (p.feeAmount ?? 0), 0);
  // The rate that was actually settled, taken from the payments made on this
  // bill; a bill already in base currency needs none.
  const settledRate = bill.currency === baseCurrency
    ? null
    : (bill.payments.find((p) => p.exchangeRateToBase && p.exchangeRateToBase > 0)?.exchangeRateToBase
        ?? bill.exchangeRateToBase
        ?? null);
  const landed = landedCost({
    baseCurrency,
    currency: bill.currency,
    exchangeRateToBase: settledRate,
    feesBase,
    lines: bill.items.map((i) => ({ id: i.id, quantity: i.quantity, lineTotal: i.lineTotal })),
  });
  const landedById = new Map(landed.lines.map((l) => [l.id, l]));
  const showLanded = feesBase > 0 || bill.currency !== baseCurrency;

  // How this transfer compared with the published rate. Monitoring only — the
  // figures above all come from what the bank statement showed. Null whenever
  // the honest answer is "we cannot say": no cached rate, a stale one, or no
  // settled rate on this bill.
  const premium = await settlementPremium({
    currency: bill.currency,
    baseCurrency,
    settledRate: settledRate,
  }).catch(readFailed("(app)/inventory/supplier-bills/[id]/page.tsx", null));

  return (
    <div className="space-y-4">
      <RecordAddress kind="supplierBill" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/inventory/supplier-bills"
        title={bill.billNumber}
        status={{ label: billStatusLabel(bill.status), tone: bill.status === "PAID" ? "success" : bill.status === "CANCELLED" ? "danger" : bill.status === "PART_PAID" ? "warning" : draft ? "neutral" : "sky" }}
        secondary={
          <>
            {booked ? (
              <Link href={`/inventory/supplier-credits/new?billId=${bill.id}`} className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                Credit note
              </Link>
            ) : null}
            {editable ? (
              <Link href={`/inventory/supplier-bills/${shortId(bill.id)}/edit`} className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                Change
              </Link>
            ) : null}
            <RecordPreviewButton variant="button" label="Preview" pdfUrl={`/api/procurement/documents/supplier-bill/${bill.id}`} title={`Bill ${bill.billNumber}`} />
            <Link prefetch={false} href={`/api/procurement/documents/supplier-bill/${bill.id}`} target="_blank" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
              Print
            </Link>
          </>
        }
        primary={
          draft ? (
            <form action={postSupplierBillAction}>
              <input type="hidden" name="id" value={bill.id} />
              <SubmitButton bare className="btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold">Post bill</SubmitButton>
            </form>
          ) : payable ? (
            <Link href="#payments" className="btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold">Record payment</Link>
          ) : undefined
        }
        overflow={
          bill.status !== "CANCELLED" && bill.paidAmount === 0 ? (
            <RowActionsMenu label={`More for ${bill.billNumber}`} size="compact">
              <MenuDestructiveRow>
                <form action={cancelSupplierBillAction}>
                  <input type="hidden" name="id" value={bill.id} />
                  <ConfirmSubmitButton message="Cancel this bill? This can't be undone." confirmLabel="Cancel bill" className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Cancel bill</ConfirmSubmitButton>
                </form>
              </MenuDestructiveRow>
            </RowActionsMenu>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={cardClass}>
            <p className={cardHead}>What was billed</p>
            {showLanded ? (
              <div className="border-b border-[var(--line)] bg-[var(--panel-strong)] px-4 py-3">
                <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">Full cost, for setting prices</p>
                <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
                  Goods <span className="font-semibold tabular-nums">{formatMoney(landed.goodsBase, baseCurrency)}</span>
                  {" + "}charges <span className="font-semibold tabular-nums">{formatMoney(landed.feesBase, baseCurrency)}</span>
                  {" = "}<span className="font-semibold tabular-nums text-[var(--accent)]">{formatMoney(landed.landedBase, baseCurrency)}</span>
                </p>
                <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                  {settledRate
                    ? `Paid at ${settledRate.toLocaleString()} ${baseCurrency} per ${bill.currency}, worked out from what left the account.`
                    : `Charges are shared across the lines by value.`}
                  {landed.feesBase > 0 ? " Higher than cost of sales, because the books record charges separately." : null}
                </p>
                {premium ? (
                  <p className="mt-1.5 text-[0.75rem]">
                    <span className={premium.premiumPct > 5 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-[var(--ink-muted)]"}>
                      {premium.premiumPct >= 0 ? "+" : ""}{premium.premiumPct.toFixed(1)}% against the published rate
                    </span>
                    <span className="text-[var(--ink-muted)]">
                      {" "}({premium.reference.rate.toLocaleString()} {baseCurrency}/{bill.currency}, {premium.reference.source}).
                    </span>
                  </p>
                ) : null}
              </div>
            ) : null}
            <DataTable
              frameless
              rows={bill.items}
              getRowKey={(item) => item.id}
              empty="Nothing on this bill."
              columns={[
                { key: "description", header: "Item", className: "font-semibold text-[var(--ink)]", cell: (item) => item.description },
                { key: "qty", header: "How many", align: "right", className: "tabular-nums text-[var(--ink-muted)]", cell: (item) => item.quantity },
                { key: "unitCost", header: "Cost each", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (item) => formatMoney(item.unitCost, bill.currency) },
                { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]", cell: (item) => formatMoney(item.lineTotal, bill.currency) },
                // Only shown when it differs from the invoice value — on a
                // base-currency bill with no charges the two are the same number
                // and a second column of it is noise.
                ...(showLanded
                  ? [{
                      key: "landed",
                      header: `Full cost each (${baseCurrency})`,
                      align: "right" as const,
                      className: "whitespace-nowrap tabular-nums font-semibold text-[var(--accent)]",
                      cell: (item: (typeof bill.items)[number]) => {
                        const l = landedById.get(item.id);
                        return l ? formatMoney(l.landedUnitBase, baseCurrency) : "—";
                      },
                    }]
                  : []),
              ]}
              renderMobileCard={(item) => {
                const l = showLanded ? landedById.get(item.id) : undefined;
                return (
                  <div className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                      <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(item.lineTotal, bill.currency)}</p>
                    </div>
                    <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                      {item.quantity} at {formatMoney(item.unitCost, bill.currency)} each
                      {l ? `, full cost ${formatMoney(l.landedUnitBase, baseCurrency)} each` : ""}
                    </p>
                  </div>
                );
              }}
              tableFooter={
                <>
                  <tr>
                    <td colSpan={3} className="px-4 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Before tax</td>
                    <td className="px-4 py-2 text-right font-bold text-[var(--ink)] tabular-nums">{formatMoney(bill.subtotal, bill.currency)}</td>
                    {showLanded ? <td /> : null}
                  </tr>
                  <tr>
                    <td colSpan={3} className="px-4 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Tax</td>
                    <td className="px-4 py-2 text-right font-bold text-[var(--ink)] tabular-nums">{formatMoney(bill.taxAmount, bill.currency)}</td>
                    {showLanded ? <td /> : null}
                  </tr>
                  <tr>
                    <td colSpan={3} className="px-4 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink)]">Total</td>
                    <td className="px-4 py-2 text-right font-bold text-[var(--ink)] tabular-nums">{formatMoney(bill.totalAmount, bill.currency)}</td>
                    {showLanded ? <td /> : null}
                  </tr>
                </>
              }
            />
          </section>

          {bill.notes ? (
            <section className={cardClass}>
              <p className={cardHead}>Notes</p>
              <p className="whitespace-pre-wrap px-4 py-3 text-[0.8125rem] text-[var(--ink)]">{bill.notes}</p>
            </section>
          ) : null}

          <section className={cardClass}>
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2">
              <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Supplier&apos;s invoice</p>
              {bill.files.length < BILL_FILES_PER_BILL ? <BillFileUpload billId={bill.id} /> : null}
            </div>
            {bill.files.length === 0 ? (
              <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">No file yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {bill.files.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <a href={`/api/procurement/bill-files/${file.id}`} target="_blank" rel="noopener" className="min-w-0 text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline [overflow-wrap:anywhere]">
                      {file.fileName}
                    </a>
                    <span className="flex shrink-0 items-center gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                      {fileSizeLabel(file.sizeBytes)}, {fmt(file.uploadedAt)}
                      <form action={deleteSupplierBillFileAction}>
                        <input type="hidden" name="id" value={file.id} />
                        <ConfirmSubmitButton message={`Remove ${file.fileName} from this bill?`} confirmLabel="Remove file" className="font-semibold text-red-600 hover:text-red-700 dark:text-red-400">Remove</ConfirmSubmitButton>
                      </form>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {bill.creditUses.length > 0 || spareCredits.length > 0 ? (
            <section className={cardClass}>
              <p className={cardHead}>Supplier credit</p>
              {spareCredits.length > 0 ? (
                <form action={applySupplierCreditAction} className="grid gap-3 border-b border-[var(--line)] p-4 sm:grid-cols-3">
                  <input type="hidden" name="billId" value={bill.id} />
                  <input type="hidden" name="back" value={`/inventory/supplier-bills/${shortId(bill.id)}`} />
                  <label className={`${fieldLabel} sm:col-span-2`}>
                    Use credit from
                    <select name="creditId" required className={fieldBox}>
                      {spareCredits.map((c) => <option key={c.id} value={c.id}>{docNo(c.creditNumber)}, {formatMoney(creditLeft(c), bill.currency)} left</option>)}
                    </select>
                  </label>
                  <label className={fieldLabel}>
                    Amount
                    <input name="amount" type="number" min={0.01} max={balance} step={0.01} defaultValue={Math.min(balance, creditLeft(spareCredits[0]))} required className={`${fieldBox} text-right`} />
                  </label>
                  <div className="flex justify-end sm:col-span-3">
                    <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold">Use credit</SubmitButton>
                  </div>
                </form>
              ) : null}
              {bill.creditUses.length > 0 ? (
                <ul className="divide-y divide-[var(--line)]">
                  {bill.creditUses.map((use) => (
                    <li key={use.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[0.8125rem]">
                      <Link href={`/inventory/supplier-credits/${linkRef(use.credit.creditNumber, use.credit.id)}`} className="font-semibold text-[var(--accent)] hover:underline">{docNo(use.credit.creditNumber)}</Link>
                      <span className="text-[var(--ink-muted)]">{fmt(use.usedAt)}</span>
                      <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(use.amount, bill.currency)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <section id="payments" className={`${cardClass} scroll-mt-4`}>
            <p className={cardHead}>Payments</p>
            {draft ? (
              <p className="border-b border-[var(--line)] px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">Post the bill to record a payment.</p>
            ) : null}
            {payable ? (
              <form action={createSupplierPaymentAction} className="grid gap-3 border-b border-[var(--line)] p-4 sm:grid-cols-2 xl:grid-cols-4">
                <input type="hidden" name="billId" value={bill.id} />
                <label className={fieldLabel}>
                  Amount *
                  <input name="amount" type="number" min={0.01} max={balance} step={0.01} required className={`${fieldBox} text-right`} />
                  <span className="mt-1 block font-normal">Up to {formatMoney(balance, bill.currency)}</span>
                </label>
                <label className={fieldLabel}>
                  How it was paid
                  <select name="method" defaultValue="BANK_TRANSFER" className={fieldBox}>
                    <option value="CASH">Cash</option>
                    <option value="MOBILE_MONEY">Mobile money</option>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CARD">Card</option>
                    <option value="OTHER">Other</option>
                  </select>
                </label>
                <label className={fieldLabel}>
                  Reference
                  <input name="reference" className={fieldBox} />
                </label>
                <label className={fieldLabel}>
                  Date paid
                  <input name="paidAt" type="date" defaultValue={eatDateKey()} className={fieldBox} />
                </label>
                <label className={`${fieldLabel} sm:col-span-2 xl:col-span-3`}>
                  Note
                  <input name="note" className={fieldBox} />
                </label>
                <div className="flex items-end justify-end">
                  {/* Quiet on purpose: the bar's Record payment is the page's one filled button and it leads here. */}
                  <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold">Save payment</SubmitButton>
                </div>
              </form>
            ) : null}
            <DataTable
              frameless
              rows={bill.payments}
              getRowKey={(payment) => payment.id}
              empty="No payments yet."
              columns={[
                { key: "date", header: "Date paid", className: "whitespace-nowrap text-[var(--ink)]", cell: (payment) => fmt(payment.paidAt) },
                { key: "method", header: "How it was paid", className: "text-[var(--ink-muted)]", cell: (payment) => enumLabel(payment.method) },
                {
                  key: "reference",
                  header: "Reference",
                  className: "hidden text-[var(--ink-muted)] sm:table-cell",
                  headerClassName: "hidden sm:table-cell",
                  cell: (payment) => payment.reference ?? "—",
                },
                { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (payment) => formatMoney(payment.amount, payment.currency) },
              ]}
              actions={(payment) => (
                <form action={deleteSupplierPaymentAction}>
                  <input type="hidden" name="id" value={payment.id} />
                  <input type="hidden" name="billId" value={bill.id} />
                  <ConfirmSubmitButton message="Delete this payment? The recorded amount will be reversed and this can't be undone." confirmLabel="Delete payment" className="font-semibold text-red-600 hover:text-red-700 dark:text-red-400">Delete</ConfirmSubmitButton>
                </form>
              )}
              renderMobileCard={(payment) => (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(payment.amount, payment.currency)}</p>
                    <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                      {fmt(payment.paidAt)}, {enumLabel(payment.method).toLowerCase()}{payment.reference ? `, ${payment.reference}` : ""}
                    </p>
                  </div>
                  <form action={deleteSupplierPaymentAction} className="shrink-0">
                    <input type="hidden" name="id" value={payment.id} />
                    <input type="hidden" name="billId" value={bill.id} />
                    <ConfirmSubmitButton message="Delete this payment? The recorded amount will be reversed and this can't be undone." confirmLabel="Delete payment" className="text-[0.75rem] font-semibold text-red-600 hover:text-red-700 dark:text-red-400">Delete</ConfirmSubmitButton>
                  </form>
                </div>
              )}
            />
          </section>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{
              label: "Still to pay",
              value: formatMoney(Math.max(0, balance), bill.currency),
              tone: bill.status === "CANCELLED" ? "ink" : balance > 0 ? "warn" : "good",
            }}
            rows={[
              { label: "Issued", value: fmt(bill.issuedAt) },
              { label: "Due", value: fmt(bill.dueAt) },
              { label: "Total", value: formatMoney(bill.totalAmount, bill.currency) },
              { label: "Paid", value: formatMoney(bill.paidAmount - bill.creditedAmount, bill.currency) },
              ...(bill.creditedAmount > 0 ? [{ label: "Credited", value: formatMoney(bill.creditedAmount, bill.currency) }] : []),
              ...(bill.supplierRef ? [{ label: "Supplier's invoice number", value: bill.supplierRef }] : []),
              { label: "Recorded by", value: bill.createdBy.name || bill.createdBy.email },
            ]}
            party={{ title: "Supplier", name: bill.supplier.name, href: `/inventory/suppliers/${shortId(bill.supplier.id)}` }}
            related={[
              bill.po
                ? { label: bill.po.reference ?? "Order", href: `/inventory/purchase-orders/${shortId(bill.po.id)}`, sub: "order" }
                : { label: "No order", sub: "billed directly" },
              bill.grn
                ? { label: bill.grn.grnNumber, href: `/inventory/goods-received/${linkRef(bill.grn.grnNumber, bill.grn.id)}`, sub: bill.grn.status === "CANCELLED" ? "goods received, cancelled" : "goods received" }
                : { label: "Nothing received yet", sub: "billed before delivery" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
