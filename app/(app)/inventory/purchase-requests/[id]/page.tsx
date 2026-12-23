import { shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type RelatedDoc, type SummaryRow } from "@/components/record/RecordSummaryRail";
import type { BadgeTone } from "@/components/ui/StatusBadge";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { RecordPreviewButton } from "@/components/record/RecordPreviewButton";
import { convertPurchaseRequestToPoAction, deletePurchaseRequestAction, reviewPurchaseRequestAction } from "../actions";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { readFailed } from "@/lib/read-failed";
export const dynamic = "force-dynamic";

// What the stored status reads as on the screen.
const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CONVERTED: "Ordered",
  CANCELLED: "Cancelled",
};
const URGENCY_LABELS: Record<string, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const fieldClass =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const filledButton = "btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold";
const quietButton =
  "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";

export default async function PurchaseRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId } = await requireOrgSession();
  const id = await recordId("purchaseRequest", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  const request = await prisma.purchaseRequest.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true } },
      requestedBy: { select: { name: true, email: true } },
      reviewedBy: { select: { name: true, email: true } },
      convertedPo: { select: { id: true, reference: true } },
      items: { include: { part: { select: { sku: true, name: true } } }, orderBy: { createdAt: "asc" } },
    },
  }).catch(readFailed("(app)/inventory/purchase-requests/[id]/page.tsx", null));
  // A request of another branch is treated as not there (ADR-012).
  if (!request || request.orgId !== orgId || !canSeeBranch(user, request.branchId)) notFound();

  const suppliers = await prisma.supplier.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const showCosts = can.viewCosts(user);
  const canBuy = can.manageBuying(user);
  const total = request.items.reduce((sum, item) => sum + item.quantity * (item.estimatedUnitCost ?? 0), 0);
  // Review is only actionable before a decision: once approved the path forward
  // is Convert to PO, and rejected/cancelled/converted requests are terminal.
  const canReview = ["DRAFT", "SUBMITTED"].includes(request.status);
  const canConvert = canBuy && request.status === "APPROVED";
  // One-click convert when the request already names its supplier — the same
  // fast path the list page uses. Otherwise the convert card below collects it.
  const quickConvert = canConvert && !request.convertedPo && request.supplierId;

  const needsSupplier = canConvert && !request.convertedPo && !request.supplierId;
  const statusTone: BadgeTone =
    request.status === "APPROVED" ? "success" : request.status === "REJECTED" ? "danger" : request.status === "CONVERTED" ? "violet" : request.status === "SUBMITTED" ? "sky" : "neutral";

  const rows: SummaryRow[] = [
    { label: "Requested by", value: request.requestedBy.name || request.requestedBy.email },
    { label: "Asked on", value: fmt(request.createdAt) },
    { label: "How urgent", value: URGENCY_LABELS[request.priority] ?? request.priority },
    { label: "Needed by", value: fmt(request.neededBy) },
    { label: "Items", value: request.items.length },
    ...(request.supplier ? [] : [{ label: "Supplier", value: "No preference" }]),
    ...(request.reviewedBy ? [{ label: "Decided by", value: request.reviewedBy.name || request.reviewedBy.email }] : []),
  ];
  const related: RelatedDoc[] = [
    ...(canBuy && request.convertedPo
      ? [{ label: request.convertedPo.reference ?? "Order", sub: "order", href: `/inventory/purchase-orders/${shortId(request.convertedPo.id)}` }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <RecordAddress kind="purchaseRequest" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/inventory/purchase-requests"
        title={request.requestNumber}
        status={{ label: STATUS_LABELS[request.status] ?? request.status, tone: statusTone }}
        secondary={
          <>
            <RecordPreviewButton variant="button" label="Preview" pdfUrl={`/api/procurement/documents/purchase-request/${request.id}`} title={`Purchase Request ${request.requestNumber}`} />
            <Link prefetch={false} href={`/api/procurement/documents/purchase-request/${request.id}`} target="_blank" className={quietButton}>
              Print
            </Link>
          </>
        }
        primary={
          canReview ? (
            // Sends the decision form below, so a note typed there goes with it.
            <button type="submit" form="pr-review" name="action" value="APPROVED" className={filledButton}>Approve</button>
          ) : quickConvert ? (
            <form action={convertPurchaseRequestToPoAction}>
              <input type="hidden" name="id" value={request.id} />
              <input type="hidden" name="supplierId" value={request.supplierId ?? ""} />
              <SubmitButton bare className={filledButton}>Make an order</SubmitButton>
            </form>
          ) : needsSupplier ? (
            <Link href="#convert" className={filledButton}>Make an order</Link>
          ) : undefined
        }
        overflow={
          <RowActionsMenu label={`Actions for request ${request.requestNumber}`} size="compact">
            <MenuDestructiveRow>
              <form action={deletePurchaseRequestAction}>
                <input type="hidden" name="id" value={request.id} />
                <SubmitButton bare className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Delete request</SubmitButton>
              </form>
            </MenuDestructiveRow>
          </RowActionsMenu>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className={cardClass}>
            <div className={cardHeadClass}>Items</div>
            <DataTable
              frameless
              dense
              rows={request.items}
              getRowKey={(item) => item.id}
              empty="No items on this request."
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
                { key: "qty", header: "How many", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (item) => item.quantity },
                ...(showCosts ? [{ key: "estCost", header: "Cost each", align: "right" as const, className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (item: (typeof request.items)[number]) => (item.estimatedUnitCost ?? 0).toLocaleString() },
                { key: "total", header: "Total", align: "right" as const, className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]", cell: (item: (typeof request.items)[number]) => (item.quantity * (item.estimatedUnitCost ?? 0)).toLocaleString() }] : []),
              ]}
              renderMobileCard={(item) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                    {showCosts ? <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{(item.quantity * (item.estimatedUnitCost ?? 0)).toLocaleString()}</p> : null}
                  </div>
                  <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                    {showCosts ? `${item.quantity} at ${(item.estimatedUnitCost ?? 0).toLocaleString()} each` : `${item.quantity} needed`}
                  </p>
                </div>
              )}
              tableFooter={showCosts ? (
                <tr>
                  <td colSpan={3} className="px-3 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Estimated total</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums text-[var(--ink)]">{total.toLocaleString()}</td>
                </tr>
              ) : undefined}
            />
          </div>

          {request.reason || request.notes || request.reviewNote ? (
            <div className={cardClass}>
              <div className={cardHeadClass}>Notes</div>
              <div className="space-y-2 p-4 text-[0.8125rem] text-[var(--ink)]">
                {request.reason ? <p><span className="font-semibold">Why it is needed:</span> {request.reason}</p> : null}
                {request.notes ? <p className="whitespace-pre-wrap">{request.notes}</p> : null}
                {request.reviewNote ? <p><span className="font-semibold">Note with the decision:</span> {request.reviewNote}</p> : null}
              </div>
            </div>
          ) : null}

          {needsSupplier ? (
            <form id="convert" action={convertPurchaseRequestToPoAction} className={`${cardClass} scroll-mt-4`}>
              <input type="hidden" name="id" value={request.id} />
              <div className={cardHeadClass}>Make an order</div>
              <div className="grid gap-3 p-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="pr-convert-supplier" className={labelClass}>Supplier <span className="text-red-600 dark:text-red-400">*</span></label>
                  <select id="pr-convert-supplier" name="supplierId" defaultValue={request.supplierId ?? ""} required className={fieldClass}>
                    <option value="">Choose a supplier</option>
                    {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pr-convert-reference" className={labelClass}>Order number</label>
                  <input id="pr-convert-reference" name="reference" className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="pr-convert-expected" className={labelClass}>Expected on</label>
                  <input id="pr-convert-expected" name="expectedAt" type="date" className={fieldClass} />
                </div>
              </div>
              <div className="border-t border-[var(--line)] px-4 py-3">
                <SubmitButton bare className={filledButton}>Make the order</SubmitButton>
              </div>
            </form>
          ) : null}

          {canReview ? (
            <form id="pr-review" action={reviewPurchaseRequestAction} className={cardClass}>
              <input type="hidden" name="id" value={request.id} />
              <div className={cardHeadClass}>Your decision</div>
              <div className="p-4">
                <label htmlFor="f-reviewNote" className={labelClass}>Note to go with your decision</label>
                <textarea id="f-reviewNote" name="reviewNote" rows={2} className={fieldClass} />
              </div>
              {/* Approve is the main button in the bar above; it sends this same form. */}
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-3">
                <SubmitButton bare name="action" value="REJECTED" className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400">Reject</SubmitButton>
                <SubmitButton bare name="action" value="CANCELLED" className={quietButton}>Cancel request</SubmitButton>
              </div>
            </form>
          ) : null}

          {["REJECTED", "CANCELLED"].includes(request.status) ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
              This request was <span className="font-semibold text-[var(--ink)]">{(STATUS_LABELS[request.status] ?? request.status).toLowerCase()}</span>
              {request.reviewedBy ? <> by {request.reviewedBy.name || request.reviewedBy.email}</> : null}
              {request.reviewNote ? <>: {request.reviewNote}</> : "."}
            </div>
          ) : null}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={showCosts ? { label: "Estimated total", value: total.toLocaleString() } : { label: "Items", value: String(request.items.length) }}
            rows={rows}
            party={request.supplier ? { title: "Supplier", name: request.supplier.name, href: canBuy ? `/inventory/suppliers/${shortId(request.supplier.id)}` : undefined } : null}
            related={related}
          />
        </div>
      </div>
    </div>
  );
}
