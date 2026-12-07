import Link from "next/link";

import { PAGE_SIZES } from "@/lib/pagination";
import { RememberPageSize } from "@/components/ui/RememberPageSize";
import { TableFitGuard } from "@/components/ui/TableFitGuard";
import { Fragment, type ReactNode } from "react";

/**
 * Shared, lean table used across the app.
 *
 * Server-component friendly (no hooks, no "use client") so cells can hold
 * server-action <form>s. Renders a bordered frame, a hairline header, and
 * row-separated compact rows. Provide `actions` to append a right-aligned
 * actions column — omit it entirely when a table has no row actions.
 *
 * ── Cell typography (one scale for every table in the app) ──
 * Cells inherit the table's 13px body size — do NOT set `text-xs`/`text-sm`/
 * `text-[0.8125rem]` on cells; that is what made tables disagree page to page.
 *   • identifiers / document numbers → `mono font-semibold` (never `mono`)
 *   • money + quantities            → `tabular-nums whitespace-nowrap`
 *                                     (`font-semibold` for the emphasis column)
 *   • secondary line inside a cell  → `text-[0.75rem] text-[var(--ink-muted)]`
 * Use `dense` for sub-tables inside a detail card; leave list tables default.
 */

type Align = "left" | "right" | "center";

export type DataTableColumn<T> = {
  /** Unique column id. */
  key: string;
  /** Header label. Leave empty for an unlabeled column. */
  header?: ReactNode;
  /**
   * Cell renderer.
   *
   * `variant` says which copy is being drawn. Every row is rendered twice —
   * once as a mobile card, once as a table row — with CSS hiding one. That is
   * invisible until a cell emits an id: two elements then share it, and
   * anything resolving that id, including an input's form= association, binds
   * to whichever came first in the DOM. On a desktop window that is the hidden
   * card, so the visible fields are not the ones that submit. Cells that emit
   * an id must fold the variant into it.
   */
  cell: (row: T, index: number, variant: "card" | "table") => ReactNode;
  /** Extra classes on each <td> (e.g. mono, max-w-[220px] truncate, whitespace-nowrap). */
  className?: string;
  /** Extra classes on the <th>. */
  headerClassName?: string;
  align?: Align;
  /** Makes the header a sort link (needs the table's `sort` prop). */
  sortKey?: string;
  /** Direction on the first click. Default "asc"; use "desc" for dates and amounts. */
  sortFirst?: SortDir;
};

export type SortDir = "asc" | "desc";

/**
 * Server-side sorting. The table renders sortable headers as links built by
 * `hrefFor`; the page reads the choice from its URL and orders its query.
 */
export type TableSort = {
  /** The active column's sortKey, or null when the list is in its default order. */
  key: string | null;
  dir: SortDir;
  hrefFor: (key: string, dir: SortDir) => string;
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T, index: number) => string;
  /** Optional right-aligned actions column. May return null per row. */
  /** Row actions. Takes `variant` for the same reason `cell` does. */
  actions?: (row: T, index: number, variant: "card" | "table") => ReactNode;
  /** Shown when there are no rows. */
  empty?: ReactNode;
  /**
   * Optional mobile card renderer. When provided, cards show below `lg` and
   * the table shows from `lg` up. When omitted, an auto-generated card is built
   * from the columns (label → value), so a table NEVER horizontal-scrolls on a
   * phone. Pass a custom renderer for a nicer, purpose-built card.
   */
  renderMobileCard?: (row: T, index: number) => ReactNode;
  /**
   * Opt out of the auto-generated mobile card and keep the raw (scrolling)
   * table on small screens. Only for tables where a stacked card genuinely
   * doesn't fit (e.g. a wide numeric matrix meant to be scanned as a grid).
   */
  noAutoCard?: boolean;
  /**
   * The window width from which the table replaces the cards. `lg` by default;
   * `2xl` for a table in a side column, which is narrow on a laptop although
   * the window is wide.
   */
  cardsUntil?: "lg" | "2xl";
  /** Extra classes on the outer frame. */
  className?: string;
  /** Drop the bordered frame — for embedding inside an existing card. */
  frameless?: boolean;
  /**
   * Server-side pagination. When provided, the component renders a pagination
   * footer automatically below the table. Omit only for tables that genuinely
   * show every row.
   */
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    hrefForPage: (page: number) => string;
    unit?: string;
    /** Offer the 20/50/100 selector. Omit on tables where size is fixed. */
    hrefForSize?: (size: number) => string;
  };
  /**
   * Extra classes for a specific row's <tr> — e.g. tint rows that need
   * attention ("bg-amber-500/5") or add a left status strip.
   */
  rowClassName?: (row: T, index: number) => string | undefined;
  /**
   * Rendered inside <tfoot>, after all rows. Pass complete <tr> elements
   * (use `colCount` to size colSpans). For totals/summary rows.
   */
  tableFooter?: ReactNode;
  /**
   * Render a full-width section row *before* this row (group separators,
   * date headers). Return null/undefined for no separator.
   */
  renderSectionRow?: (row: T, index: number) => ReactNode;
  /** Tighter cells (px-3 py-2) — for report tables and detail sub-tables. */
  dense?: boolean;
  /** Hide the header row (line-item editors, simple key/value tables). */
  hideHeader?: boolean;
/**
 * Row click handler (client components only — e.g. open a detail drawer).
 * Pair with `rowClassName` returning "cursor-pointer". Interactive elements
 * inside cells should stopPropagation.
 */
onRowClick?: (row: T, index: number) => void;
  /** Sortable headers; see `TableSort`. */
  sort?: TableSort;
  /**
   * Keep the header in view while the page scrolls, from the xl breakpoint.
   * A sideways scroller cannot pin a header, so there the table clips
   * instead; when its columns do not fit, TableFitGuard gives the sideways
   * scroll back and the header stops pinning. Below xl the table scrolls
   * sideways as usual. A wrapper around the table must not be
   * overflow-hidden at xl (use xl:overflow-clip), or the header cannot pin.
   */
  stickyHeader?: boolean;
};

function SortArrow({ dir }: { dir: SortDir | null }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={dir ? "text-[var(--ink)]" : "opacity-0 transition-opacity group-hover/th:opacity-50"}>
      {dir === "asc" ? <path d="M5 2 8.5 7h-7z" fill="currentColor" />
        : dir === "desc" ? <path d="M5 8 1.5 3h7z" fill="currentColor" />
        : <path d="M5 1.5 7.5 4.5h-5zM5 8.5 2.5 5.5h5z" fill="currentColor" />}
    </svg>
  );
}

/** Total <td> count of a DataTable — for colSpan in tableFooter/section rows. */
export function colCount<T>(props: Pick<DataTableProps<T>, "columns" | "actions">) {
  return props.columns.length + (props.actions ? 1 : 0);
}

function alignClass(align: Align | undefined) {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
}

export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  actions,
  empty = "No records found.",
  renderMobileCard,
  noAutoCard,
  cardsUntil = "lg",
  className,
  frameless,
  pagination,
  rowClassName,
  tableFooter,
  renderSectionRow,
  dense,
  hideHeader,
  onRowClick,
  sort,
  stickyHeader,
}: DataTableProps<T>) {
  // A phone always gets a stacked representation unless a table explicitly opts
  // out — no more horizontal-scrolling (or, worse, clipped) tables on mobile.
  const autoCard = !renderMobileCard && !noAutoCard;
  const hasMobileView = Boolean(renderMobileCard) || autoCard;
  // Literal class names, so Tailwind sees both breakpoints.
  const cardsClass = cardsUntil === "2xl" ? "2xl:hidden" : "lg:hidden";
  const tableShowClass = cardsUntil === "2xl" ? "hidden 2xl:block" : "hidden lg:block";
  const cell = dense ? "px-3 py-2" : "px-4 py-3";
  const headCell = dense ? "px-3 py-2" : "px-4 py-2.5";
  const footer = pagination ? (
    <TablePagination
      page={pagination.page}
      totalPages={Math.max(1, Math.ceil(pagination.total / pagination.pageSize))}
      rangeStart={pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1}
      rangeEnd={Math.min(pagination.page * pagination.pageSize, pagination.total)}
      total={pagination.total}
      hrefForPage={pagination.hrefForPage}
      unit={pagination.unit}
      pageSize={pagination.pageSize}
      hrefForSize={pagination.hrefForSize}
    />
  ) : null;

  if (rows.length === 0) {
    return (
      <div className={frameless ? undefined : "space-y-3"}>
        <div className={frameless ? "px-6 py-16 text-center text-sm text-[var(--ink-muted)]" : "rounded-xl border border-[var(--line)] bg-[var(--panel)] px-6 py-16 text-center text-sm text-[var(--ink-muted)]"}>
          {empty}
        </div>
        {footer}
      </div>
    );
  }

  const frame = frameless
    ? (className ?? "")
    : `${stickyHeader ? "overflow-hidden xl:overflow-clip" : "overflow-hidden"} rounded-2xl border border-[var(--line)] bg-[var(--panel)] ${className ?? ""}`;
  // overflow-clip, not hidden, and no sideways scroller: either would become
  // the header's scroll container and stop it sticking to the page.
  // The page scrolls inside <main>, which pins sticky content below its top
  // padding; offset by that padding so the header meets the top edge.
  // Only from xl: below that a wide table needs its sideways scroller back.
  // TableFitGuard marks the scroller data-wide when the columns do not fit:
  // the table scrolls sideways again, and since a sideways scroller stops the
  // browser pinning the header, the guard moves it by --dt-shift instead.
  const stick = stickyHeader ? "xl:sticky xl:top-[calc(-1*var(--mobile-shell-top,0px))] xl:z-10 bg-[var(--panel)] xl:group-data-[wide=true]/dts:relative xl:group-data-[wide=true]/dts:top-0 xl:group-data-[wide=true]/dts:translate-y-[var(--dt-shift,0px)]" : "";

  const table = (
    <div className={frame}>
      {/* Mobile cards — explicit renderer, else auto-generated from columns. */}
      {renderMobileCard ? (
        <div className={cardsClass}>
          {rows.map((row, i) => (
            <div key={getRowKey(row, i)} className={i > 0 ? "border-t border-[var(--line)]/40" : ""}>
              {renderMobileCard(row, i)}
            </div>
          ))}
        </div>
      ) : autoCard ? (
        <div className={cardsClass}>
          {rows.map((row, i) => (
            <div
              key={getRowKey(row, i)}
              onClick={onRowClick ? () => onRowClick(row, i) : undefined}
              className={`${dense ? "px-3 py-2.5" : "px-4 py-3"} space-y-1.5 ${i > 0 ? "border-t border-[var(--line)]/40" : ""} ${rowClassName?.(row, i) ?? ""}`}
            >
              {columns.map((c, ci) => {
                const value = c.cell(row, i, "card");
                if (value === null || value === undefined || value === false || value === "") return null;
                // Lead with the first column as the card's title (unless header-less).
                if (ci === 0 && !hideHeader) {
                  return (
                    <div key={c.key} className="text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                      {value}
                    </div>
                  );
                }
                return (
                  <div key={c.key} className="flex items-start justify-between gap-3 text-[0.8125rem]">
                    {c.header ? (
                      <span className="shrink-0 pt-0.5 text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                        {c.header}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 text-right [overflow-wrap:anywhere]">{value}</span>
                  </div>
                );
              })}
              {actions ? <div className="flex flex-wrap items-center justify-end gap-1 pt-0.5">{actions(row, i, "card")}</div> : null}
            </div>
          ))}
        </div>
      ) : null}

      {/* Table */}
      <div
        data-dt-scroller={stickyHeader ? "" : undefined}
        className={`${stickyHeader ? "group/dts overflow-x-auto xl:overflow-visible xl:data-[wide=true]:overflow-x-auto" : "overflow-x-auto"} ${hasMobileView ? tableShowClass : "block"}`}
      >
        {stickyHeader ? <TableFitGuard /> : null}
        <table className="w-full text-left text-[0.8125rem]">
          {hideHeader ? null : (
            <thead>
              {/* One header treatment for every table in the app — do not
                  override per call site. */}
              {/* Quiet header: small muted labels on the panel itself, one
                  hairline under them, so the rows carry the weight. */}
              <tr className="border-b border-[var(--line)] text-[0.6875rem] text-[var(--ink-muted)]">
                {columns.map((c) => {
                  const sortable = Boolean(sort && c.sortKey && c.header);
                  const active = sortable && sort!.key === c.sortKey;
                  const dir: SortDir | null = active ? sort!.dir : null;
                  return (
                    <th
                      key={c.key}
                      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                      className={`${headCell} ${stick} whitespace-nowrap font-medium ${alignClass(c.align)} ${c.headerClassName ?? ""}`}
                    >
                      {sortable ? (
                        <Link
                          href={sort!.hrefFor(c.sortKey!, active ? (dir === "asc" ? "desc" : "asc") : (c.sortFirst ?? "asc"))}
                          className={`group/th inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] ${active ? "text-[var(--ink)]" : ""} ${c.align === "right" ? "flex-row-reverse" : ""}`}
                        >
                          {c.header}
                          <SortArrow dir={dir} />
                        </Link>
                      ) : c.header}
                    </th>
                  );
                })}
                {actions ? (
                  <th className={`${headCell} ${stick} text-right font-medium`}>
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-[var(--line)]/50">
            {rows.map((row, i) => {
              const section = renderSectionRow?.(row, i);
              const tr = (
                <tr
                  key={getRowKey(row, i)}
                  onClick={onRowClick ? () => onRowClick(row, i) : undefined}
                  className={`group/row transition-colors hover:bg-[var(--panel-strong)]/50 ${rowClassName?.(row, i) ?? ""}`}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`${cell} ${alignClass(c.align)} ${c.className ?? ""}`}>
                      {c.cell(row, i, "table")}
                    </td>
                  ))}
                  {actions ? (
                    <td className={`${cell} text-right`}>
                      <div className="inline-flex items-center justify-end gap-1">{actions(row, i, "table")}</div>
                    </td>
                  ) : null}
                </tr>
              );
              if (!section) return tr;
              return (
                <Fragment key={`s-${getRowKey(row, i)}`}>
                  <tr className="bg-[var(--panel-strong)]/50">
                    <td colSpan={columns.length + (actions ? 1 : 0)} className={`${dense ? "px-3 py-1.5" : "px-4 py-2"} text-[0.6875rem] font-semibold text-[var(--ink-muted)]`}>
                      {section}
                    </td>
                  </tr>
                  {tr}
                </Fragment>
              );
            })}
          </tbody>
          {tableFooter ? (
            <tfoot className="border-t border-[var(--line)] bg-[var(--panel-strong)]/40 text-[0.8125rem] font-semibold">
              {tableFooter}
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  );

  if (!footer) return table;
  return (
    <div className="space-y-3">
      {table}
      {footer}
    </div>
  );
}

export type TablePaginationProps = {
  page: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  /** Build the href for a given page number. */
  hrefForPage: (page: number) => string;
  /** Noun for the total, e.g. "messages". */
  unit?: string;
  /** Current page size. Pass with `hrefForSize` to offer the size selector. */
  pageSize?: number;
  /** Build the href for a given page size. Omit to hide the selector. */
  hrefForSize?: (size: number) => string;
};

export function TablePagination({
  page,
  totalPages,
  rangeStart,
  rangeEnd,
  total,
  hrefForPage,
  unit = "records",
  pageSize,
  hrefForSize,
}: TablePaginationProps) {
  if (total <= 0) return null;

  const iconBtn = "inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg transition-colors";
  const chevron = (dir: "left" | "right") => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
    </svg>
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
      {hrefForSize && pageSize ? <RememberPageSize pageSize={pageSize} /> : null}
      <span>
        <span className="font-semibold tabular-nums text-[var(--ink)]">{rangeStart} to {rangeEnd}</span> of{" "}
        <span className="font-semibold tabular-nums text-[var(--ink)]">{total}</span> {unit}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        {/* Plain links, not a <select>: this footer renders inside server
            components, and links keep the chosen size in the URL so the view is
            shareable and the back button behaves. Hidden when there is only one
            page — there is nothing to widen. */}
        {hrefForSize && total > PAGE_SIZES[0] ? (
          <span className="flex items-center gap-2">
            <span className="text-[0.75rem]">Rows</span>
            <span className="inline-flex rounded-lg bg-[var(--panel-strong)] p-0.5">
              {PAGE_SIZES.map((size) => (
                size === pageSize ? (
                  <span key={size} aria-current="true" className="rounded-md bg-[var(--panel)] px-2.5 py-1 font-semibold tabular-nums text-[var(--ink)] shadow-sm">{size}</span>
                ) : (
                  <Link key={size} href={hrefForSize(size)} className="rounded-md px-2.5 py-1 tabular-nums transition-colors hover:text-[var(--ink)]">{size}</Link>
                )
              ))}
            </span>
          </span>
        ) : null}
        <span className="flex items-center gap-1">
          {page > 1 ? (
            <Link href={hrefForPage(page - 1)} aria-label="Previous page" className={`${iconBtn} text-[var(--ink)] hover:bg-[var(--panel-strong)]`}>{chevron("left")}</Link>
          ) : (
            <span aria-hidden="true" className={`${iconBtn} text-[var(--ink-muted)]/30`}>{chevron("left")}</span>
          )}
          <span className="px-1 tabular-nums">
            <span className="font-semibold text-[var(--ink)]">{page}</span> / {totalPages}
          </span>
          {page < totalPages ? (
            <Link href={hrefForPage(page + 1)} aria-label="Next page" className={`${iconBtn} text-[var(--ink)] hover:bg-[var(--panel-strong)]`}>{chevron("right")}</Link>
          ) : (
            <span aria-hidden="true" className={`${iconBtn} text-[var(--ink-muted)]/30`}>{chevron("right")}</span>
          )}
        </span>
      </div>
    </div>
  );
}
