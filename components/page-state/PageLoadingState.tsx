export type PageLoadingVariant = "default" | "detail" | "list" | "table";

/**
 * Placeholders shown while a page's data loads. They take the shape of the
 * page that is coming (tiles, a toolbar, table rows with a title and a
 * second line) so the content lands where the eye already is, rather than
 * replacing a few large grey slabs.
 */

function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-[var(--panel-strong)] ${className}`} />;
}

function Tiles({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="dc-card space-y-2.5 px-4 py-3.5">
          <Bar className="h-3 w-20" />
          <Bar className="h-6 w-24" />
          <Bar className="h-2.5 w-16" />
        </div>
      ))}
    </div>
  );
}

function Toolbar() {
  return (
    <div className="dc-card space-y-3 p-3">
      <div className="flex items-center gap-2">
        <Bar className="h-9 w-full max-w-sm rounded-[10px]" />
        <Bar className="ml-auto hidden h-9 w-24 rounded-[10px] lg:block" />
        <Bar className="hidden h-9 w-28 rounded-[10px] lg:block" />
      </div>
      <div className="flex gap-4">
        {["w-14", "w-20", "w-16", "w-20", "w-14"].map((w, i) => (
          <Bar key={i} className={`h-3 ${w}`} />
        ))}
      </div>
    </div>
  );
}

// Widths vary per row so the placeholder reads as text, not as stripes.
const ROW_WIDTHS = ["w-40", "w-52", "w-36", "w-48", "w-44", "w-32", "w-56", "w-40"];

function TableRows({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="hidden items-center gap-6 border-b border-[var(--line)] px-4 py-3 lg:flex">
        <Bar className="h-2.5 w-14" />
        <Bar className="ml-auto h-2.5 w-12" />
        <Bar className="h-2.5 w-12" />
        <Bar className="h-2.5 w-10" />
      </div>
      <div className="divide-y divide-[var(--line)]/50">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5" style={{ opacity: 1 - i * 0.08 }}>
            <Bar className="hidden h-9 w-9 shrink-0 rounded-xl lg:block" />
            <div className="min-w-0 flex-1 space-y-2">
              <Bar className={`h-3 ${ROW_WIDTHS[i % ROW_WIDTHS.length]} max-w-full`} />
              <Bar className="h-2.5 w-24" />
            </div>
            <Bar className="hidden h-5 w-20 rounded-full lg:block" />
            <Bar className="hidden h-3 w-24 lg:block" />
            <Bar className="h-3 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageLoadingState({ variant = "default" }: { variant?: PageLoadingVariant }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      {variant === "table" ? (
        <TableRows />
      ) : variant === "list" ? (
        <>
          <Tiles />
          <Toolbar />
          <TableRows />
        </>
      ) : variant === "detail" ? (
        <>
          <div className="dc-card space-y-3 p-5">
            <Bar className="h-5 w-56" />
            <Bar className="h-3 w-80 max-w-full" />
          </div>
          <div className="flex gap-4 overflow-hidden px-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <Bar key={i} className="h-3 w-20 shrink-0" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <div className="dc-card space-y-3 p-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Bar key={i} className={`h-3 ${ROW_WIDTHS[i]} max-w-full`} />
              ))}
            </div>
            <div className="dc-card space-y-3 p-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Bar key={i} className="h-3 w-full" />
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <Tiles />
          <TableRows rows={6} />
        </>
      )}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
