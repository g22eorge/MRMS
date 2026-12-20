import { needsDetailsWhere } from "@/lib/inventory/purchase-details";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { enumLabel } from "@/lib/labels";
import { formatMoney } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { reverseGoodsReceivedAction } from "@/app/(app)/inventory/purchase-orders/actions";
import { flashError } from "@/lib/flash";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

const GRN_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  POSTED: "success",
  CANCELLED: "danger",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function GoodsReceivedDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const { id: ref } = await params;
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "PURCHASE_ORDERS");
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;
  const id = await recordId("goodsReceived", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  // A receipt of another branch is treated as not there (ADR-012).
  const grn = await prisma.goodsReceived.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    include: {
      supplier: { select: { id: true, name: true, contactName: true, phone: true, email: true } },
      po: {
        select: {
          id: true,
          reference: true,
          status: true,
          orderedAt: true,
          expectedAt: true,
          items: { select: { qtyOrdered: true, qtyReceived: true, unitCost: true } },
        },
      },
      location: { select: { name: true, code: true } },
      createdBy: { select: { name: true, email: true } },
      supplierBills: {
        orderBy: { issuedAt: "desc" },
        select: {
          id: true,
          billNumber: true,
          status: true,
          supplierRef: true,
          totalAmount: true,
          paidAmount: true,
          currency: true,
          issuedAt: true,
          dueAt: true,
        },
      },
      items: {
        include: { part: { select: { id: true, sku: true, name: true, qtyOnHand: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  }).catch(readFailed("(app)/inventory/goods-received/[id]/page.tsx", null));

  if (!grn) notFound();

  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const total = grn.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
  const totalQty = grn.items.reduce((sum, item) => sum + item.quantity, 0);
  const linkedPoLines = grn.items.filter((item) => item.poItemId).length;
  // A cancelled bill is not owed.
  const liveBills = grn.supplierBills.filter((bill) => bill.status !== "CANCELLED");
  const billTotal = liveBills.reduce((sum, bill) => sum + bill.totalAmount, 0);
  const billPaid = liveBills.reduce((sum, bill) => sum + bill.paidAmount, 0);
  const billBalance = Math.max(0, billTotal - billPaid);
  const poOrderedQty = grn.po?.items.reduce((sum, item) => sum + item.qtyOrdered, 0) ?? 0;
  const poReceivedQty = grn.po?.items.reduce((sum, item) => sum + item.qtyReceived, 0) ?? 0;
  const locationLabel = `${grn.location.name}${grn.location.code ? ` (${grn.location.code})` : ""}`;
  const poLabel = grn.po ? grn.po.reference ?? `PO-${grn.po.id.slice(-6).toUpperCase()}` : null;
  const postedBy = grn.createdBy.name || grn.createdBy.email;
  const billParams = new URLSearchParams({ supplierId: grn.supplier.id, grnId: grn.id });
  if (grn.po) billParams.set("poId", grn.po.id);
  // Still missing its supplier or cost: adding those makes the bill.
  const needsDetails = grn.po ? (await prisma.purchaseOrder.count({ where: { id: grn.po.id, orgId, ...needsDetailsWhere } })) > 0 : false;
  const newBillHref = needsDetails && grn.po ? `/inventory/purchase-orders/${shortId(grn.po.id)}#cost` : `/inventory/supplier-bills/new?${billParams.toString()}`;

  // M5: a POSTED GRN can be reversed (voided) to undo the stock receipt. One
  // with a live bill is refused with the bill to cancel first.
  const hasActiveBill = liveBills.length > 0;
  const canReverse = grn.status === "POSTED";

  return (
    <div className="space-y-4">
      <RecordAddress kind="goodsReceived" id={id} orgId={orgId} />
      {sp.error ? (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-700 dark:text-red-400">
          {sp.error}
        </p>
      ) : null}
      <RecordActionBar
        backHref="/inventory/goods-received"
        title={grn.grnNumber}
        status={{ label: grn.status === "POSTED" ? "Received" : grn.status, tone: toneFor(GRN_STATUS_TONES, grn.status, "success") }}
        secondary={
          <>
            <RecordPreviewButton variant="button" label="Preview" pdfUrl={`/api/procurement/documents/goods-received/${grn.id}`} title={`Goods received ${grn.grnNumber}`} />
            <Link prefetch={false} href={`/api/procurement/documents/goods-received/${grn.id}`} target="_blank" className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">Print</Link>
          </>
        }
        primary={
          grn.status === "POSTED" && !hasActiveBill ? (
            <Link href={newBillHref} className="btn-premium rounded-lg px-3 py-2 text-xs font-semibold">{needsDetails ? "Add cost" : "Create bill"}</Link>
          ) : undefined
        }
        overflow={
          canReverse ? (
            <RowActionsMenu label={`More for ${grn.grnNumber}`} size="compact">
              <MenuDestructiveRow>
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    // The action refuses a GRN that is already billed, or whose
                    // stock has since been sold, and says why. That reason was
                    // thrown away here, so the page re-rendered unchanged and the
                    // operator was left to guess whether the click had registered.
                    const res = await reverseGoodsReceivedAction(fd);
                    if (res?.error) redirect(flashError(`/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`, res.error));
                    revalidatePath(`/inventory/goods-received/${grn.id}`);
                  }}
                >
                  <input type="hidden" name="grnId" value={grn.id} />
                  <SubmitButton bare className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Undo this delivery</SubmitButton>
                </form>
              </MenuDestructiveRow>
            </RowActionsMenu>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={cardClass}>
            <p className={cardHead}>What was received</p>
            <DataTable
              frameless
              rows={grn.items}
              getRowKey={(item) => item.id}
              rowClassName={() => "align-top"}
              empty="Nothing on this delivery."
              columns={[
                {
                  key: "description",
                  header: "Item",
                  cell: (item) => (
                    <>
                      {item.part ? (
                        <Link href={`/inventory/${item.part.id}`} className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">{item.part.name}</Link>
                      ) : (
                        <p className="font-semibold text-[var(--ink)]">{item.description}</p>
                      )}
                      <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                        {item.part && item.part.name !== item.description ? `${item.description}, ` : ""}
                        {item.poItemId ? "on the order" : "not on an order"}
                        {item.part ? "" : ", not a stock item"}
                      </p>
                    </>
                  ),
                },
                {
                  key: "qty",
                  header: "How many",
                  align: "right",
                  className: "font-semibold tabular-nums text-[var(--ink)]",
                  cell: (item) => item.quantity.toLocaleString(),
                },
                {
                  key: "unitCost",
                  header: "Cost each",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
                  cell: (item) => formatMoney(item.unitCost, homeCurrency),
                },
                {
                  key: "lineTotal",
                  header: "Total",
                  align: "right",
                  className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
                  cell: (item) => formatMoney(item.quantity * item.unitCost, homeCurrency),
                },
                {
                  key: "onHand",
                  header: "In stock now",
                  align: "right",
                  headerClassName: "hidden xl:table-cell",
                  className: "hidden tabular-nums text-[var(--ink-muted)] xl:table-cell",
                  cell: (item) => (item.part ? item.part.qtyOnHand.toLocaleString() : "—"),
                },
              ]}
              renderMobileCard={(item) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    {item.part ? (
                      <Link href={`/inventory/${item.part.id}`} className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.part.name}</Link>
                    ) : (
                      <p className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                    )}
                    <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(item.quantity * item.unitCost, homeCurrency)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                    {item.quantity.toLocaleString()} at {formatMoney(item.unitCost, homeCurrency)} each, {item.poItemId ? "on the order" : "not on an order"}
                  </p>
                </div>
              )}
              tableFooter={
                <tr>
                  <td className="px-4 py-3 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Total</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-[var(--ink)]">{totalQty.toLocaleString()}</td>
                  <td className="px-4 py-3" />
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-[var(--ink)]">{formatMoney(total, homeCurrency)}</td>
                  <td className="hidden px-4 py-3 xl:table-cell" />
                </tr>
              }
            />
          </section>

          {grn.note ? (
            <section className={cardClass}>
              <p className={cardHead}>Note</p>
              <p className="whitespace-pre-wrap px-4 py-3 text-[0.8125rem] text-[var(--ink)]">{grn.note}</p>
            </section>
          ) : null}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: grn.status === "CANCELLED" ? "Value, cancelled" : "Value received", value: formatMoney(total, homeCurrency), tone: grn.status === "CANCELLED" ? "crit" : undefined }}
            rows={[
              { label: "Received on", value: fmt(grn.receivedAt) },
              { label: "Received into", value: locationLabel },
              { label: "Received by", value: postedBy },
              { label: "Units", value: totalQty.toLocaleString() },
              {
                label: "Order match",
                value: grn.po ? `${linkedPoLines} of ${grn.items.length} on the order` : "No order",
              },
              ...(grn.po && poOrderedQty > 0
                ? [{ label: "Order received so far", value: `${poReceivedQty.toLocaleString()} of ${poOrderedQty.toLocaleString()}` }]
                : []),
              ...(liveBills.length
                ? [{ label: "Bills still to pay", value: formatMoney(billBalance, homeCurrency) }]
                : [{ label: "Bill", value: "Not billed yet" }]),
            ]}
            party={{
              title: "Supplier",
              name: grn.supplier.name,
              href: `/inventory/suppliers/${shortId(grn.supplier.id)}`,
              org: grn.supplier.contactName,
              lines: [grn.supplier.phone, grn.supplier.email],
            }}
            related={[
              ...(grn.po && poLabel
                ? [{ label: poLabel, href: `/inventory/purchase-orders/${shortId(grn.po.id)}`, sub: `order, ${enumLabel(grn.po.status).toLowerCase()}` }]
                : []),
              ...grn.supplierBills.map((bill) => ({
                label: bill.billNumber,
                href: `/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`,
                sub: bill.status === "CANCELLED" ? "bill, cancelled" : `bill, ${formatMoney(Math.max(0, bill.totalAmount - bill.paidAmount), bill.currency)} still to pay`,
              })),
            ]}
          />
        </div>
      </div>
    </div>
  );
}
