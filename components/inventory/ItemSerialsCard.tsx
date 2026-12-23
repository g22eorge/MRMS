import Link from "next/link";

import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { DataTable } from "@/components/ui/DataTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { SerialRow } from "@/lib/inventory/serial-list";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const fieldClass =
  "h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const rowButton = "text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--accent)]";

type Action = (formData: FormData) => Promise<void>;

/** The serial numbers of one item: which are here, and where the others went. */
export function ItemSerialsCard({
  partId,
  rows,
  total,
  missing,
  canManage,
  recordAction,
  forgetAction,
  writeOffAction,
}: {
  partId: string;
  rows: SerialRow[];
  total: number;
  /** Units on a shelf without a serial number yet. */
  missing: Array<{ locationId: string; locationName: string; count: number }>;
  canManage: boolean;
  recordAction: Action;
  forgetAction: Action;
  writeOffAction: Action;
}) {
  const where = (row: SerialRow) => (row.href ? <Link href={row.href} className="hover:text-[var(--accent)] hover:underline">{row.where}</Link> : row.where);
  const actions = (row: SerialRow) =>
    canManage && row.inStock ? (
      <div className="flex justify-end gap-3">
        <form action={writeOffAction}>
          <input type="hidden" name="partId" value={partId} />
          <input type="hidden" name="serialId" value={row.id} />
          <ConfirmSubmitButton title="Write off" confirmLabel="Write off" message={`Write off ${row.serial}? One is taken out of stock. This cannot be undone.`} className={rowButton}>
            Write off
          </ConfirmSubmitButton>
        </form>
        <form action={forgetAction}>
          <input type="hidden" name="partId" value={partId} />
          <input type="hidden" name="serialId" value={row.id} />
          <ConfirmSubmitButton title="Remove" confirmLabel="Remove" message={`Remove ${row.serial}? The item stays in stock without a serial number.`} className={rowButton}>
            Remove
          </ConfirmSubmitButton>
        </form>
      </div>
    ) : null;

  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="text-[0.8125rem] font-bold text-[var(--ink)]">Serial numbers</h2>
        <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{total > rows.length ? `${rows.length} of ${total}` : total}</p>
      </div>
      {canManage
        ? missing.map((m) => (
            <form key={m.locationId} action={recordAction} className="space-y-2 border-b border-[var(--line)] bg-[var(--panel-strong)]/40 p-3">
              <input type="hidden" name="partId" value={partId} />
              <input type="hidden" name="locationId" value={m.locationId} />
              <SerialsBox name="serials" units={m.count} label={`${m.count} in ${m.locationName} without a serial number`} labelClass={labelClass} inputClass={fieldClass} />
              <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save serial numbers</SubmitButton>
            </form>
          ))
        : null}
      <DataTable
        frameless
        dense
        rows={rows}
        getRowKey={(row) => row.id}
        empty="No serial numbers yet."
        columns={[
          { key: "serial", header: "Serial number", className: "mono font-semibold text-[var(--ink)]", cell: (row) => row.serial },
          { key: "where", header: "Where it is", className: "text-[var(--ink)]", cell: where },
          { key: "date", header: "Since", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => row.since },
        ]}
        actions={canManage ? actions : undefined}
        renderMobileCard={(row) => (
          <div className="px-4 py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <p className="mono min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.serial}</p>
              <p className="shrink-0 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{row.since}</p>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
              <p className="min-w-0 [overflow-wrap:anywhere]">{where(row)}</p>
              {actions(row)}
            </div>
          </div>
        )}
      />
    </section>
  );
}
