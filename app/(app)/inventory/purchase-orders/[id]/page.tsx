import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchForNewRecord, branchWhere, canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import { formatMoney } from "@/lib/currency";
import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type RelatedDoc, type SummaryRow } from "@/components/record/RecordSummaryRail";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { needsDetailsWhere, isUnknownSupplier } from "@/lib/inventory/purchase-details";
import { PurchaseDetailsForm } from "./PurchaseDetailsForm";
import { ReceiveStockForm } from "./ReceiveStockForm";
import { POMetaForm } from "./POMetaForm";
import { deletePurchaseOrderAction, setPurchaseOrderStatusAction } from "../actions";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  ORDERED: "sky",
  PARTIAL: "warning",
  RECEIVED: "success",
  CANCELLED: "danger",
};

// What the stored status reads as on the screen.
const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ORDERED: "Ordered",
  PARTIAL: "Part received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const fieldClass =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const filledButton = "btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold";
const quietButton =
  "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";

function fmtDate(d: Date | null) {
  return d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

function poNumber(po: { reference: string | null; id: string }) {
  return po.reference ?? `PO-${po.id.slice(-6).toUpperCase()}`;
}

export default async function PurchaseOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string }>;
}) {
  const { id: ref } = await params;
  const sp = (await searchParams) ?? {};
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "PURCHASE_ORDERS");
  const id = await recordId("purchaseOrder", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true, isActive: true } },
      goodsReceivedNotes: {
        include: {
          location: { select: { name: true, code: true } },
          items: { select: { id: true, quantity: true, unitCost: true } },
        },
        orderBy: { receivedAt: "desc" },
      },
      items: {
        include: { part: { select: { id: true, name: true, sku: true, trackSerials: true, purchaseUomFactor: true } } },
        orderBy: { createdAt: "asc" },
      },
      purchaseRequests: {
        select: { id: true, requestNumber: true, status: true },
        orderBy: { createdAt: "desc" },
      },
      supplierBills: {
        select: { id: true, billNumber: true, status: true, totalAmount: true, currency: true },
        orderBy: { issuedAt: "desc" },
      },
      _count: { select: { purchaseRequests: true, supplierBills: true } },
    },
  });

  // An order of another branch is treated as not there (ADR-012).
  if (!po || po.orgId !== orgId || !canSeeBranch(user, po.branchId)) notFound();

  const totalOrdered = po.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0);
  const receivedQty = po.items.reduce((sum, item) => sum + item.qtyReceived, 0);
  const orderedQty = po.items.reduce((sum, item) => sum + item.qtyOrdered, 0);
  const canReceive = ["ORDERED", "PARTIAL"].includes(po.status);
  const canCancel = !["RECEIVED", "CANCELLED"].includes(po.status) && receivedQty === 0;
  const isOverdue = canReceive && po.expectedAt && po.expectedAt < new Date();

  // Goods in, but the supplier or a cost still to be found.
  const needsDetails = (await prisma.purchaseOrder.count({ where: { id, orgId, ...needsDetailsWhere } })) > 0;
  const suppliers = needsDetails
    ? await prisma.supplier.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
    : [];

  // Goods are received at a location of the person's own branch (ADR-012).
  const locations = await prisma.stockLocation.findMany({
    where: { orgId, ...branchWhere(user), isActive: true },
    select: { id: true, name: true, code: true },
    orderBy: [{ name: "asc" }],
  });

  // Create the first stock location inline so receiving is never a dead-end.
  async function createLocationForPoAction(formData: FormData) {
    "use server";
    const ctx = await requireOrgSession();
    await assertModule(ctx.orgId, "PURCHASE_ORDERS");
    if (!can.manageInventory(ctx.user)) redirect("/inventory");
    assertOrgCanMutate({ access: ctx.org.access, userRole: ctx.user.role, userAccessMode: ctx.user.accessMode, kind: "GENERAL" });
    const name = String(formData.get("name") ?? "").trim();
    if (!name) return;
    const code = String(formData.get("code") ?? "").trim().toUpperCase() || null;
    try {
      await prisma.stockLocation.create({
        data: { orgId: ctx.orgId, name, code, branchId: await branchForNewRecord(prisma, ctx.orgId, ctx.user), isActive: true },
      });
    } catch {
      /* ignore duplicate code — the existing location will simply appear */
    }
    revalidatePath(`/inventory/purchase-orders/${id}`);
  }

  const rows: SummaryRow[] = [
    { label: "Ordered on", value: fmtDate(po.orderedAt) },
    {
      label: "Expected",
      value: isOverdue ? <span className="text-red-600 dark:text-red-400">{fmtDate(po.expectedAt)}, late</span> : fmtDate(po.expectedAt),
    },
    { label: "Received so far", value: `${receivedQty} of ${orderedQty}` },
    { label: "Items", value: po.items.length },
  ];
  const related: RelatedDoc[] = [
    ...po.purchaseRequests.map((req) => ({
      label: req.requestNumber,
      sub: "request",
      href: `/inventory/purchase-requests/${linkRef(req.requestNumber, req.id)}`,
    })),
    ...po.goodsReceivedNotes.map((grn) => ({
      label: grn.grnNumber,
      sub: grn.status === "CANCELLED"
        ? "goods received, cancelled"
        : `goods received ${fmtDate(grn.receivedAt)}, ${formatMoney(grn.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0), po.currency)}`,
      href: `/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`,
    })),
    ...po.supplierBills.map((bill) => ({
      label: bill.billNumber,
      sub: bill.status === "CANCELLED" ? "bill, cancelled" : `bill, ${formatMoney(bill.totalAmount, bill.currency)}`,
      href: `/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`,
    })),
  ];

  return (
    <div className="space-y-4">
      <RecordAddress kind="purchaseOrder" id={id} orgId={orgId} />
      {sp.error ? (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
          {sp.error}
        </p>
      ) : null}
      <RecordActionBar
        backHref="/inventory/purchase-orders"
        title={poNumber(po)}
        status={{ label: STATUS_LABELS[po.status] ?? po.status, tone: toneFor(STATUS_TONES, po.status) }}
        secondary={
          <>
            <RecordPreviewButton variant="button" label="Preview" pdfUrl={`/api/procurement/documents/purchase-order/${po.id}`} title={`Purchase Order ${poNumber(po)}`} />
            <Link prefetch={false} href={`/api/procurement/documents/purchase-order/${po.id}`} target="_blank" className={quietButton}>Print</Link>
          </>
        }
        primary={
          po.status === "DRAFT" ? (
            <form action={setPurchaseOrderStatusAction}>
              <input type="hidden" name="id" value={po.id} />
              <input type="hidden" name="status" value="ORDERED" />
              <SubmitButton bare className={filledButton}>Mark as ordered</SubmitButton>
            </form>
          ) : needsDetails ? (
            <Link href="#cost" className={filledButton}>Add cost</Link>
          ) : canReceive ? (
            <Link href="#receive" className={filledButton}>Receive stock</Link>
          ) : null
        }
        overflow={
          <RowActionsMenu label={`Actions for order ${poNumber(po)}`} size="compact">
            {canCancel ? (
              <MenuDestructiveRow>
                <form action={setPurchaseOrderStatusAction}>
                  <input type="hidden" name="id" value={po.id} />
                  <input type="hidden" name="status" value="CANCELLED" />
                  <SubmitButton bare className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Cancel order</SubmitButton>
                </form>
              </MenuDestructiveRow>
            ) : null}
            <MenuDestructiveRow>
              <form action={deletePurchaseOrderAction}>
                <input type="hidden" name="id" value={po.id} />
                <SubmitButton bare className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Delete order</SubmitButton>
              </form>
            </MenuDestructiveRow>
          </RowActionsMenu>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {needsDetails ? (
            <div id="cost" className={`${cardClass} scroll-mt-20`}>
              <div className={cardHeadClass}>Supplier and cost</div>
              <PurchaseDetailsForm
                // Fresh boxes once something is saved.
                key={po.updatedAt.toISOString()}
                poId={po.id}
                suppliers={suppliers}
                supplierId={isUnknownSupplier(po.supplier) ? "" : po.supplier.id}
                boughtOn={po.orderedAt?.toISOString().slice(0, 10) ?? ""}
                currency={po.currency}
                items={po.items.filter((i) => i.qtyReceived > 0).map((i) => ({ id: i.id, description: i.description, quantity: i.qtyReceived, unitCost: i.unitCost }))}
              />
            </div>
          ) : null}
          <div className={cardClass}>
            <div className={cardHeadClass}>Items</div>
            <DataTable
              frameless
              dense
              rows={po.items}
              getRowKey={(item) => item.id}
              empty="No items on this order."
              columns={[
                {
                  key: "description",
                  header: "Item",
                  cell: (item) => (
                    <>
                      <span className="block font-medium text-[var(--ink)]">{item.description}</span>
                      {item.part && item.part.name !== item.description ? (
                        <span className="block text-[0.75rem] text-[var(--ink-muted)]">{item.part.name}</span>
                      ) : null}
                    </>
                  ),
                },
                {
                  key: "ordered",
                  header: "How many",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
                  cell: (item) => item.qtyOrdered,
                },
                {
                  key: "received",
                  header: "Received",
                  align: "right",
                  className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
                  cell: (item) => item.qtyReceived,
                },
                {
                  key: "balance",
                  header: "Still to come",
                  align: "right",
                  headerClassName: "hidden xl:table-cell",
                  className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] xl:table-cell",
                  cell: (item) => Math.max(0, item.qtyOrdered - item.qtyReceived),
                },
                {
                  key: "unitCost",
                  header: "Cost each",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
                  cell: (item) => formatMoney(item.unitCost, po.currency),
                },
                {
                  key: "total",
                  header: "Total",
                  align: "right",
                  className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
                  cell: (item) => formatMoney(item.qtyOrdered * item.unitCost, po.currency),
                },
              ]}
              renderMobileCard={(item) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                    <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(item.qtyOrdered * item.unitCost, po.currency)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                    {item.qtyOrdered} at {formatMoney(item.unitCost, po.currency)} each, {item.qtyReceived} received
                  </p>
                </div>
              )}
              tableFooter={
                <tr>
                  <td colSpan={2} className="px-3 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Order total</td>
                  <td className="px-3 py-2" />
                  <td className="hidden px-3 py-2 xl:table-cell" />
                  <td className="px-3 py-2" />
                  <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums text-[var(--ink)]">{formatMoney(totalOrdered, po.currency)}</td>
                </tr>
              }
            />
          </div>

          {canReceive && locations.length > 0 ? (
            <div id="receive" className="scroll-mt-4">
              <ReceiveStockForm
                poId={po.id}
                locations={locations}
                items={po.items.map((item) => ({
                  id: item.id,
                  description: item.description,
                  qtyOrdered: item.qtyOrdered,
                  qtyReceived: item.qtyReceived,
                  trackSerials: item.part?.trackSerials ?? false,
                  unitsEach: item.part?.purchaseUomFactor && item.part.purchaseUomFactor > 0 ? item.part.purchaseUomFactor : 1,
                }))}
              />
            </div>
          ) : null}
          {canReceive && locations.length === 0 ? (
            <div id="receive" className={`${cardClass} scroll-mt-4`}>
              <div className={cardHeadClass}>Receive stock</div>
              <form action={createLocationForPoAction} className="space-y-3 p-4">
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">Stock needs a place to go. Add the first one here.</p>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
                  <div>
                    <label htmlFor="po-location-name" className={labelClass}>Name of the place <span className="text-red-600 dark:text-red-400">*</span></label>
                    <input id="po-location-name" name="name" required className={fieldClass} />
                  </div>
                  <div>
                    <label htmlFor="po-location-code" className={labelClass}>Short code</label>
                    <input id="po-location-code" name="code" className={fieldClass} />
                  </div>
                </div>
                <SubmitButton bare className={filledButton}>Save and continue</SubmitButton>
              </form>
            </div>
          ) : null}

          {po.notes ? (
            <div className={cardClass}>
              <div className={cardHeadClass}>Notes</div>
              <p className="whitespace-pre-wrap p-4 text-[0.8125rem] text-[var(--ink-muted)]">{po.notes}</p>
            </div>
          ) : null}

          {po.status !== "RECEIVED" && po.status !== "CANCELLED" ? (
            <details className={cardClass}>
              <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]">
                More: change the order number, dates or notes
              </summary>
              <div className="border-t border-[var(--line)]">
                <POMetaForm po={{ id: po.id, reference: po.reference, orderedAt: po.orderedAt, expectedAt: po.expectedAt, notes: po.notes, status: po.status }} />
              </div>
            </details>
          ) : null}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Order total", value: formatMoney(totalOrdered, po.currency) }}
            rows={rows}
            party={{ title: "Supplier", name: po.supplier.name, href: isUnknownSupplier(po.supplier) ? undefined : `/inventory/suppliers/${shortId(po.supplier.id)}` }}
            related={related}
          />
        </div>
      </div>
    </div>
  );
}
