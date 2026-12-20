import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { approveStockCountAction, cancelStockCountAction } from "../actions";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

// Stored codes never reach the screen.
const STATUS_WORDS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
  CANCELLED: "Cancelled",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function StockCountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId } = await requireOrgSession();
  const id = await recordId("stockCount", ref, orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  const count = await prisma.stockCount.findUnique({
    where: { id },
    include: {
      location: { select: { name: true, code: true } },
      createdBy: { select: { name: true, email: true } },
      approvedBy: { select: { name: true, email: true } },
      items: {
        include: { part: { select: { sku: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  }).catch(readFailed("(app)/inventory/stock-counts/[id]/page.tsx", null));

  // A count of another branch is treated as not there (ADR-012).
  if (!count || count.orgId !== orgId || !canSeeBranch(user, count.branchId)) notFound();

  const fmt = (d: Date | null) =>
    d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";

  const varianceLines = count.items.filter((item) => item.varianceQty !== 0).length;
  const statusLabel = STATUS_WORDS[count.status] ?? count.status.charAt(0) + count.status.slice(1).toLowerCase().replaceAll("_", " ");
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  const differenceClass = (n: number) => (n !== 0 ? "text-amber-700 dark:text-amber-400" : "text-[var(--ink-muted)]");

  return (
    <div className="space-y-4">
      <RecordAddress kind="stockCount" id={id} orgId={orgId} />
      <RecordActionBar
        backHref="/inventory/stock-counts"
        title={count.countNumber}
        status={{ label: statusLabel, tone: count.status === "APPROVED" ? "success" : count.status === "CANCELLED" ? "danger" : "sky" }}
        primary={
          count.status === "SUBMITTED" ? (
            <form action={approveStockCountAction}>
              <input type="hidden" name="id" value={count.id} />
              <ConfirmSubmitButton
                message="Approve this count and change the stock to match it? Every difference is applied to the stock figures, and this cannot be undone."
                confirmLabel="Approve and update stock"
                className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold">
                Approve and update stock
              </ConfirmSubmitButton>
            </form>
          ) : null
        }
        overflow={
          count.status === "SUBMITTED" ? (
            <RowActionsMenu label={`Actions for ${count.countNumber}`} size="compact">
              <MenuDestructiveRow>
                <form action={cancelStockCountAction}>
                  <input type="hidden" name="id" value={count.id} />
                  <ConfirmSubmitButton message="Cancel this stock count? This cannot be undone." confirmLabel="Cancel count" className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400">Cancel count</ConfirmSubmitButton>
                </form>
              </MenuDestructiveRow>
            </RowActionsMenu>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className={cardClass}>
            <p className={cardHead}>Items counted</p>
            <DataTable
              frameless
              rows={count.items}
              getRowKey={(item) => item.id}
              rowClassName={(item) => (item.varianceQty !== 0 ? "bg-amber-500/5" : undefined)}
              empty="No items were counted."
              columns={[
                {
                  key: "item",
                  header: "Item",
                  cell: (item) => (
                    <>
                      <p className="font-semibold text-[var(--ink)]">{item.part.name}</p>
                      <p className="mono text-[0.75rem] text-[var(--ink-muted)]">{item.part.sku}</p>
                    </>
                  ),
                },
                { key: "system", header: "Expected", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (item) => item.systemQty },
                { key: "counted", header: "Counted", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (item) => item.countedQty },
                {
                  key: "variance",
                  header: "Difference",
                  align: "right",
                  className: "whitespace-nowrap font-semibold tabular-nums",
                  cell: (item) => <span className={differenceClass(item.varianceQty)}>{signed(item.varianceQty)}</span>,
                },
                {
                  key: "note",
                  header: "Note",
                  className: "hidden text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
                  headerClassName: "hidden xl:table-cell",
                  cell: (item) => item.note ?? "—",
                },
              ]}
              renderMobileCard={(item) => (
                <div className={`px-4 py-3 ${item.varianceQty !== 0 ? "bg-amber-500/5" : ""}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{item.part.name}</p>
                    <span className={`shrink-0 font-semibold tabular-nums ${differenceClass(item.varianceQty)}`}>{item.varianceQty === 0 ? "Matches" : signed(item.varianceQty)}</span>
                  </div>
                  <p className="mt-1 truncate text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                    Expected {item.systemQty}, counted {item.countedQty}{item.note ? `, ${item.note}` : ""}
                  </p>
                </div>
              )}
            />
          </div>

          {count.note ? (
            <div className={cardClass}>
              <p className={cardHead}>Note</p>
              <p className="whitespace-pre-wrap px-4 py-3 text-sm text-[var(--ink)]">{count.note}</p>
            </div>
          ) : null}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={
              varianceLines > 0
                ? { label: "Items that did not match", value: String(varianceLines), tone: "warn" }
                : { label: "Items counted", value: String(count.items.length), tone: count.items.length > 0 ? "good" : "ink" }
            }
            rows={[
              {
                label: "Location",
                value: (
                  <Link href="/inventory/locations" className="hover:text-[var(--accent)]">
                    {count.location.name}{count.location.code ? ` (${count.location.code})` : ""}
                  </Link>
                ),
              },
              { label: "Counted on", value: fmt(count.countedAt) },
              { label: "Counted by", value: count.createdBy.name || count.createdBy.email },
              { label: "Items counted", value: count.items.length },
              { label: "Status", value: statusLabel },
              ...(count.approvedBy ? [{ label: "Approved by", value: count.approvedBy.name || count.approvedBy.email }] : []),
              ...(count.approvedAt ? [{ label: "Approved on", value: fmt(count.approvedAt) }] : []),
            ]}
          />
        </div>
      </div>
    </div>
  );
}
