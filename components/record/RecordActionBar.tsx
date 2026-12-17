import Link from "next/link";
import type { ReactNode } from "react";

import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { docNo } from "@/lib/document-number-display";

/**
 * RecordActionBar — the single top action bar for any record detail page
 * (invoice, quotation, sale, client, supplier, …). One row: Back · eyebrow+title
 * · status pill · then the ranked action cluster (secondary → primary → overflow ⋮).
 *
 * The caller composes concrete action nodes; this component only owns the layout
 * and the ranking slots so every record type reads the same. Reuse it — do not
 * hand-roll per-page action rows. (Documents import it as `DocumentActionBar`.)
 */
export function RecordActionBar({
  backHref,
  title,
  status,
  primary,
  secondary,
  overflow,
}: {
  backHref: string;
  title: string;
  status?: { label: string; tone: BadgeTone } | null;
  /** The one contextual primary action (e.g. Collect Payment). */
  primary?: ReactNode;
  /** Secondary buttons — Send, PDF, Edit. */
  secondary?: ReactNode;
  /** The ⋮ overflow menu node (destructive / rare actions). */
  overflow?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3">
      {/* On a phone the top bar already has a back arrow, so this one shows
          from the small breakpoint up (AM4). */}
      <div className="flex min-w-0 flex-1 basis-[14rem] items-center gap-3">
        <Link
          href={backHref}
          aria-label="Back"
          className="btn-premium-secondary hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[0.8125rem] sm:flex"
        >
          ←
        </Link>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h1 className="min-w-0 text-[1rem] font-bold leading-tight [overflow-wrap:anywhere] sm:truncate">{docNo(title)}</h1>
          {status ? (
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          ) : null}
        </div>
      </div>

      {(secondary || primary) && (
        <div className="flex flex-wrap items-center gap-2 max-sm:order-2 max-sm:w-full sm:ml-auto sm:justify-end">
          {secondary}
          {primary}
        </div>
      )}
      {/* On a phone the ⋮ menu sits on the title row, not alone on a third. */}
      {overflow ? <div className={`shrink-0 max-sm:order-1 ${secondary || primary ? "sm:-ml-1" : "ml-auto"}`}>{overflow}</div> : null}
    </div>
  );
}
