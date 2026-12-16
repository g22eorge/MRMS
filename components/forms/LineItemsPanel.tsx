import type { ReactNode } from "react";

type LineItemsPanelProps = {
  title: string;
  subtitle?: string;
  addLabel?: string;
  onAddLine: () => void;
  /** Another button beside the add button, e.g. "Count everything here". */
  extraAction?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  dense?: boolean;
};

export function LineItemsPanel({
  title,
  subtitle,
  addLabel = "+ Add Line",
  onAddLine,
  extraAction,
  children,
  footer,
  className = "",
  dense = false,
}: LineItemsPanelProps) {
  return (
    <div className={`overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] ${className}`}>
      <div className={`flex items-center justify-between border-b border-[var(--line)] ${dense ? "px-3 py-2" : "px-5 py-3"}`}>
        <div>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">{title}</p>
          {subtitle ? <p className="text-[0.75rem] text-[var(--ink-muted)]">{subtitle}</p> : null}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {extraAction}
          <button
            type="button"
            onClick={onAddLine}
            className="rounded-md bg-[var(--accent)]/15 px-3 py-1 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/25"
          >
            {addLabel}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">{children}</div>
      {footer}
    </div>
  );
}

export type PartSelectOption = {
  id: string;
  sku: string;
  name: string;
  unitCost?: number | null;
  sellingPrice?: number | null;
  qtyOnHand?: number;
};

type PartSelectProps = {
  value: string;
  parts: PartSelectOption[];
  onChange: (partId: string) => void;
  allowCustom?: boolean;
  customLabel?: string;
  showStock?: boolean;
  showCreateOption?: boolean;
  createOptionLabel?: string;
  className?: string;
  ariaLabel?: string;
};

export function PartSelect({
  value,
  parts,
  onChange,
  allowCustom = true,
  customLabel = "Custom",
  showStock = false,
  showCreateOption = false,
  createOptionLabel = "+ Create new…",
  className = "w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-xs text-[var(--ink)]",
  ariaLabel = "Item",
}: PartSelectProps) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(event) => onChange(event.target.value)} className={className}>
      {/* Without a blank choice the box showed the first item while nothing
          was chosen, and saving was refused for a line that looked filled in. */}
      {allowCustom ? <option value="">{customLabel}</option> : value === "" ? <option value="" disabled>{customLabel === "Custom" ? "Select item" : customLabel}</option> : null}
      {showCreateOption ? <option value="__new__">{createOptionLabel}</option> : null}
      {parts.map((part) => (
        <option key={part.id} value={part.id}>
          {part.name}
          {showStock && part.qtyOnHand != null ? ` (${part.qtyOnHand})` : ""}
        </option>
      ))}
    </select>
  );
}

const inputClass =
  "w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export { inputClass as lineItemInputClass };
