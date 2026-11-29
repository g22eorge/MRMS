"use client";

import { useBulkSelection } from "./BulkSelectionProvider";

// Quiet until wanted: shows on row hover or keyboard focus, and on every row
// once anything is selected (the bulk bar then offers select-all).
export function RowCheckbox({ quotationId }: { quotationId: string }) {
  const { isSelected, toggle, selected } = useBulkSelection();
  const checked = isSelected(quotationId);
  const visible = checked || selected.size > 0;
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={() => toggle(quotationId)}
      aria-label="Select quotation"
      className={`h-3.5 w-3.5 cursor-pointer rounded border-[var(--line)] accent-[var(--accent)] transition-opacity focus-visible:opacity-100 ${
        visible ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
      }`}
    />
  );
}
