import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere, canSeeBranch } from "@/lib/branches/scope";
import { pageAdmits } from "@/lib/nav/page-guards";
import { formatMoney } from "@/lib/currency";
import { enumLabel } from "@/lib/labels";
import { eatDateKey } from "@/lib/date-eat";
import { docNo } from "@/lib/document-number-display";
import { recordId } from "@/lib/routing/record-ref";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { OWED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { creditLeft } from "@/lib/procurement/supplier-credits";
import { readFailed } from "@/lib/read-failed";
import { recordSupplierRefundAction, applySupplierCreditAction } from "../actions";

export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const fieldLabel = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const fieldBox = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/60";

export default async function SupplierCreditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId } = await requireOrgSession();
  if (!pageAdmits("/inventory/supplier-credits", user)) redirect("/inventory");
  const id = await recordId("supplierCredit", ref, orgId);

  const credit = await prisma.supplierCredit.findFirst({
    where: { id, orgId },
    include: {
      supplier: { select: { id: true, name: true } },
      bill: { select: { id: true, billNumber: true } },
      items: { orderBy: { createdAt: "asc" } },
      uses: { orderBy: { usedAt: "desc" }, include: { bill: { select: { id: true, billNumber: true } } } },
    },
  }).catch(readFailed("(app)/inventory/supplier-credits/[id]/page.tsx", null));
  // A credit of another branch is treated as not there (ADR-012).
  if (!credit || credit.orgId !== orgId || !canSeeBranch(user, credit.branchId)) notFound();

  const left = creditLeft(credit);
  const usedOnBills = credit.uses.filter((use) => use.billId).reduce((sum, use) => sum + use.amount, 0);
  const refunded = credit.uses.filter((use) => !use.billId).reduce((sum, use) => sum + use.amount, 0);
  const openBills = left > 0
    ? await prisma.supplierBill.findMany({
        where: { orgId, ...branchWhere(user), supplierId: credit.supplierId, currency: credit.currency, status: { in: OWED_BILL_STATUSES } },
        orderBy: [{ dueAt: "asc" }, { issuedAt: "asc" }],
        select: { id: true, billNumber: true, totalAmount: true, paidAmount: true },
        take: 50,
      })
    : [];
  const fmt = (d: Date | null) => (d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—");
  const money = (n: number) => formatMoney(n, credit.currency);
  const pdf = `/api/procurement/documents/supplier-credit/${credit.id}`;

  return (
    <div className="space-y-4">
      <RecordActionBar
        backHref="/inventory/supplier-credits"
        title={credit.creditNumber}
        status={{ label: left > 0 ? "Credit to use" : "Used", tone: left > 0 ? "sky" : "success" }}
        secondary={
          <>
            <RecordPreviewButton variant="button" label="Preview" pdfUrl={pdf} title={`Credit note ${credit.creditNumber}`} />
            <Link prefetch={false} href={pdf} target="_blank" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">Print</Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={cardClass}>
            <p className={cardHead}>What was credited</p>
            <DataTable
              frameless
              rows={credit.items}
              getRowKey={(item) => item.id}
              empty="Nothing on this credit note."
              columns={[
                {
                  key: "description", header: "Item", className: "font-semibold text-[var(--ink)]",
                  cell: (item) => <>{item.description}{item.partId ? <span className="block text-[0.75rem] font-normal text-[var(--ink-muted)]">Sent back, out of stock</span> : null}</>,
                },
                { key: "qty", header: "How many", align: "right", className: "tabular-nums text-[var(--ink-muted)]", cell: (item) => item.quantity },
                { key: "unitCost", header: "Cost each", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (item) => money(item.unitCost) },
                { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]", cell: (item) => money(item.lineTotal) },
              ]}
              tableFooter={
                <>
                  <tr><td colSpan={3} className="px-4 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Tax</td><td className="px-4 py-2 text-right font-bold tabular-nums text-[var(--ink)]">{money(credit.taxAmount)}</td></tr>
                  <tr><td colSpan={3} className="px-4 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink)]">Total</td><td className="px-4 py-2 text-right font-bold tabular-nums text-[var(--ink)]">{money(credit.totalAmount)}</td></tr>
                </>
              }
            />
          </section>

          {credit.reason ? (
            <section className={cardClass}>
              <p className={cardHead}>Reason</p>
              <p className="whitespace-pre-wrap px-4 py-3 text-[0.8125rem] text-[var(--ink)]">{credit.reason}</p>
            </section>
          ) : null}

          <section className={cardClass}>
            <p className={cardHead}>How it was used</p>
            {left > 0 && openBills.length > 0 ? (
              <form action={applySupplierCreditAction} className="grid gap-3 border-b border-[var(--line)] p-4 sm:grid-cols-3">
                <input type="hidden" name="creditId" value={credit.id} />
                <label className={`${fieldLabel} sm:col-span-2`}>
                  Use on a bill
                  <select name="billId" required className={fieldBox}>
                    {openBills.map((b) => <option key={b.id} value={b.id}>{docNo(b.billNumber)}, {money(b.totalAmount - b.paidAmount)} owed</option>)}
                  </select>
                </label>
                <label className={fieldLabel}>
                  Amount
                  <input name="amount" type="number" min={0.01} max={left} step={0.01} defaultValue={Math.min(left, openBills[0].totalAmount - openBills[0].paidAmount)} required className={`${fieldBox} text-right`} />
                </label>
                <div className="flex justify-end sm:col-span-3">
                  <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold">Use credit</SubmitButton>
                </div>
              </form>
            ) : null}
            {left > 0 ? (
              <form action={recordSupplierRefundAction} className="grid gap-3 border-b border-[var(--line)] p-4 sm:grid-cols-4">
                <input type="hidden" name="creditId" value={credit.id} />
                <label className={fieldLabel}>
                  Refund received
                  <input name="amount" type="number" min={0.01} max={left} step={0.01} required className={`${fieldBox} text-right`} />
                </label>
                <label className={fieldLabel}>
                  Into
                  <select name="method" defaultValue="BANK_TRANSFER" className={fieldBox}>
                    <option value="CASH">Cash</option>
                    <option value="MOBILE_MONEY">Mobile money</option>
                    <option value="BANK_TRANSFER">Bank</option>
                    <option value="OTHER">Other</option>
                  </select>
                </label>
                <label className={fieldLabel}>
                  Date received
                  <input name="receivedAt" type="date" defaultValue={eatDateKey()} className={fieldBox} />
                </label>
                <label className={fieldLabel}>
                  Reference
                  <input name="reference" className={fieldBox} />
                </label>
                <div className="flex justify-end sm:col-span-4">
                  <SubmitButton bare className="btn-premium-secondary rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold">Save refund</SubmitButton>
                </div>
              </form>
            ) : null}
            <DataTable
              frameless
              rows={credit.uses}
              getRowKey={(use) => use.id}
              empty="Not used yet."
              columns={[
                { key: "date", header: "Date", className: "whitespace-nowrap text-[var(--ink)]", cell: (use) => fmt(use.usedAt) },
                {
                  key: "what", header: "Used on", className: "text-[var(--ink-muted)]",
                  cell: (use) => use.bill
                    ? <Link href={`/inventory/supplier-bills/${linkRef(use.bill.billNumber, use.bill.id)}`} className="text-[var(--accent)] hover:underline">{docNo(use.bill.billNumber)}</Link>
                    : `Refund, ${enumLabel(use.method ?? "OTHER").toLowerCase()}${use.reference ? `, ${use.reference}` : ""}`,
                },
                { key: "amount", header: "Amount", align: "right", className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (use) => money(use.amount) },
              ]}
            />
          </section>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Credit to use", value: money(left), tone: left > 0 ? "good" : "ink" }}
            rows={[
              { label: "Date", value: fmt(credit.issuedAt) },
              { label: "Total", value: money(credit.totalAmount) },
              { label: "Used on bills", value: money(usedOnBills) },
              { label: "Refunded", value: money(refunded) },
              ...(credit.supplierRef ? [{ label: "Supplier's number", value: credit.supplierRef }] : []),
            ]}
            party={{ title: "Supplier", name: credit.supplier.name, href: `/inventory/suppliers/${shortId(credit.supplier.id)}` }}
            related={credit.bill ? [{ label: docNo(credit.bill.billNumber), href: `/inventory/supplier-bills/${linkRef(credit.bill.billNumber, credit.bill.id)}`, sub: "raised on this bill" }] : []}
          />
        </div>
      </div>
    </div>
  );
}
