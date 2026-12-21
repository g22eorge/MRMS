import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { Role } from "@prisma/client";
import { DataTable, type DataTableColumn, type TableSort } from "@/components/ui/DataTable";
import { shownDeviceName } from "@/lib/jobs/device-name";

function deviceName(brand?: string | null, model?: string | null) {
  return shownDeviceName(brand, model) || null;
}

function jobAgeDays(receivedAt: Date): number {
  return Math.floor((Date.now() - new Date(receivedAt).getTime()) / (1000 * 60 * 60 * 24));
}

function AgeBadge({ receivedAt, status }: { receivedAt: Date; status: string }) {
  const terminal = status === "COMPLETED" || status === "CLOSED";
  const days = jobAgeDays(receivedAt);
  if (terminal) {
    return <span className="tabular-nums text-[var(--ink-muted)]">{days}d</span>;
  }
  const cls =
    days >= 8
      ? "font-semibold text-red-700 dark:text-red-400"
      : days >= 4
        ? "font-semibold text-amber-700 dark:text-amber-400"
        : "text-[var(--ink-muted)]";
  return <span className={`tabular-nums ${cls}`}>{days}d</span>;
}


import { JobStatusBadge } from "@/components/jobs/JobStatusBadge";

import { formatMoney } from "@/lib/currency";
import { formatEATDate, formatElapsedHours } from "@/lib/date-eat";
import { JobStatus, isOpenJobStatus } from "@/lib/job-status";
import { can } from "@/lib/permissions";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";

import { QuickStatusButton } from "@/components/jobs/QuickStatusButton";
import { quickMoveFor, quickStageMoveFor } from "@/lib/jobs/quick-status";
import type { TradeStage } from "@/lib/trades/templates";
import { canGenerateQuotationForStatus } from "@/lib/documents";
import { docNo } from "@/lib/document-number-display";
export type JobRow = {
  id: string;
  jobNumber: string;
  status: JobStatus;
  /** The trade stage's name, for a business with trade stages (lib/trades). */
  stageLabel?: string | null;
  /** The job's saved stage, for the one-click next stage. */
  stageKey?: string | null;
  deviceType: string;
  brand: string;
  model: string;
  clientName?: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
  /** The person at a business client; null for a person. */
  clientContact?: string | null;
  issue?: string | null;
  assignedTo?: string;
  receivedAt: Date;
  updatedAt?: Date;
  /** Past its promised time, or a week in with no promise (lib/jobs/overdue.ts). */
  overdue?: boolean;
  externalTechBill?: number | null;
  clientBill?: number | null;
  clientPaid?: boolean | null;
  /** Owed on the job's invoice after credits and payments, in base currency. Null when unknown. */
  clientOwed?: number | null;
  repairTimeline?: string | null;
  workflowReason?: WorkflowReason | null;
};

type WorkflowReason =
  | "NONE"
  | "PARTS_PENDING"
  | "SPECIALIST_ESCALATION"
  | "CLIENT_DECLINED"
  | "UNREPAIRABLE"
  | "CUSTOMER_CANCELLED"
  | "OTHER"
  | "CLIENT_APPROVED"
  | "CLIENT_APPROVED_PARTS_PENDING"
  | "CLIENT_APPROVED_AWAITING_DEVICE";

type HighlightReason = Exclude<WorkflowReason, "NONE">;

const workflowReasonConfig: Record<HighlightReason, { badge: string; label: string }> = {
  PARTS_PENDING:        { badge: "bg-amber-500/10 text-amber-800 border border-amber-400/30 dark:text-amber-400",   label: "Parts pending" },
  SPECIALIST_ESCALATION:{ badge: "bg-slate-500/10 text-slate-600 border border-slate-400/30 dark:text-slate-400", label: "Escalated" },
  CLIENT_DECLINED:      { badge: "bg-red-500/10 text-red-700 border border-red-400/30 dark:text-red-400",           label: "Declined" },
  UNREPAIRABLE:         { badge: "bg-red-500/10 text-red-700 border border-red-400/30 dark:text-red-400",           label: "Unrepairable" },
  CUSTOMER_CANCELLED:   { badge: "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",    label: "Cancelled" },
  OTHER:                { badge: "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",    label: "Other" },
  CLIENT_APPROVED:      { badge: "bg-emerald-500/10 text-emerald-700 border border-emerald-400/30 dark:text-emerald-400", label: "Approved" },
  CLIENT_APPROVED_PARTS_PENDING: { badge: "bg-amber-500/10 text-amber-800 border border-amber-400/30 dark:text-amber-400", label: "Approved, parts pending" },
  CLIENT_APPROVED_AWAITING_DEVICE: { badge: "bg-sky-500/10 text-sky-700 border border-sky-400/30 dark:text-sky-400", label: "Approved, awaiting device" },
};

type JobListFlag = { badge: string; label: string };

/** Just the text colours of a flag's badge classes, for showing it unboxed. */
function flagTextClass(badge: string): string {
  return badge.split(/\s+/).filter((c) => /(^|:)text-/.test(c)).join(" ");
}

/** "Unpaid <owed>" when the owed amount is known, plain "Unpaid" when not, null when nothing is owed. */
export function unpaidLabel(clientOwed: number | null | undefined, currency: string): string | null {
  if (typeof clientOwed !== "number") return "Unpaid";
  if (clientOwed <= 0) return null;
  return `Unpaid ${formatMoney(clientOwed, currency)}`;
}

function getJobListFlag(job: JobRow, canManagePricing: boolean, currency: string, staged = false): JobListFlag | null {
  const billed = typeof job.clientBill === "number" ? job.clientBill : null;
  const billableTerminal = invoiceStatuses.has(job.status);

  if (canManagePricing && billableTerminal && billed !== null && billed > 0 && job.clientPaid !== true) {
    const label = unpaidLabel(job.clientOwed, currency);
    if (label) {
      return {
        badge: "bg-red-500/10 text-red-700 border border-red-400/30 dark:text-red-400",
        label,
      };
    }
  }

  if (job.workflowReason && job.workflowReason !== "NONE") {
    const cfg = workflowReasonConfig[job.workflowReason as HighlightReason];
    // A trade's jobs are not repairs and carry no device.
    if (staged && cfg && job.workflowReason === "UNREPAIRABLE") return { ...cfg, label: "Cannot be done" };
    if (staged && cfg && job.workflowReason === "CLIENT_APPROVED_AWAITING_DEVICE") return { ...cfg, label: "Approved, waiting for the item" };
    if (staged && cfg && job.workflowReason === "PARTS_PENDING") return { ...cfg, label: "Waiting for materials" };
    if (staged && cfg && job.workflowReason === "CLIENT_APPROVED_PARTS_PENDING") return { ...cfg, label: "Approved, waiting for materials" };
    if (staged && cfg && job.workflowReason === "SPECIALIST_ESCALATION") return { ...cfg, label: "With an outside partner" };
    return cfg;
  }

  if (canManagePricing && billed === 0 && ["COMPLETED", "CLOSED"].includes(job.status)) {
    return {
      badge: "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]",
      label: "No charge",
    };
  }

  if (canManagePricing && typeof job.clientBill !== "number" && ["AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP"].includes(job.status)) {
    return {
      badge: "border border-amber-400/30 bg-amber-500/10 text-amber-800 dark:text-amber-400",
      label: "Needs pricing",
    };
  }

  if (canManagePricing && typeof job.clientBill === "number") {
    return {
      // Every other flag carries a dark: variant; without one this dark gold sat
      // on a dark ground at 2.98:1 and failed AA.
      badge: "bg-[var(--accent)]/10 text-[#665214] dark:text-[var(--accent)]",
      label: "Priced",
    };
  }

  return null;
}

const deviceLabel: Record<string, string> = {
  PHONE_ANDROID: "Android",
  PHONE_IPHONE:  "iPhone",
  TABLET:        "Tablet",
  WINDOWS_PC:    "Windows",
  MAC:           "Mac",
  OTHER:         "Other",
};

const invoiceStatuses = new Set<JobStatus>(["READY_FOR_PICKUP", "COMPLETED", "CLOSED"]);

/** Small SVG icons for device types */
function DeviceIcon({ type }: { type: string }) {
  if (type === "PHONE_ANDROID" || type === "PHONE_IPHONE") {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
        <path d="M5 1a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2H5Zm3 11a.75.75 0 1 1 0 1.5A.75.75 0 0 1 8 12ZM6.5 2.5h3a.5.5 0 0 1 0 1h-3a.5.5 0 0 1 0-1Z" />
      </svg>
    );
  }
  if (type === "TABLET") {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
        <path d="M2 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2Zm9 11a1 1 0 1 0-2 0 1 1 0 0 0 2 0Z" />
      </svg>
    );
  }
  if (type === "WINDOWS_PC" || type === "MAC") {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
        <path d="M1 3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5.5L4 14h8a.5.5 0 0 1 0 1H4a.5.5 0 0 1-.354-.854L5.293 12H3a2 2 0 0 1-2-2V3Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
      <path fillRule="evenodd" d="M2 2.5A.5.5 0 0 1 2.5 2h11a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-.5.5H8.5v2H10a.5.5 0 0 1 0 1H6a.5.5 0 0 1 0-1h1.5v-2H2.5A.5.5 0 0 1 2 10.5v-8Z" clipRule="evenodd" />
    </svg>
  );
}

export function JobTable({
  jobs,
  baseCurrency,
  role,
  permissions = [],
  canDelete,
  deleteAction,
  returnTo,
  pageStart,
  pageEnd,
  total,
  page,
  pageSize,
  totalPages,
  hrefForPage,
  hrefForSize,
  prevPageHref,
  nextPageHref,
  sort,
  staged = false,
  stages = null,
  itemLabel = "Item",
  workerLabel = "Staff",
}: {
  /** A trade's words for the item and the person doing the work (lib/trades). */
  itemLabel?: string;
  workerLabel?: string;
  jobs: JobRow[];
  /** Org base currency for every amount in the table. */
  baseCurrency: string;
  role: Role;
  permissions?: string[];
  canDelete?: boolean;
  deleteAction?: (formData: FormData) => Promise<void>;
  returnTo?: string;
  pageStart?: number;
  pageEnd?: number;
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  isPrevDisabled?: boolean;
  isNextDisabled?: boolean;
  /** Preferred: full page-href builder (supports arbitrary page jumps). */
  hrefForPage?: (page: number) => string;
  hrefForSize?: (size: number) => string;
  /** Legacy fallback when only prev/next hrefs are available. */
  prevPageHref?: string;
  nextPageHref?: string;
  /** Sortable column headers (keys: device, job_number, status, client, age). */
  sort?: TableSort;
  /**
   * The business moves jobs by trade stage (lib/trades). The one-click next
   * step is a repair status move, so it is not offered; the job page moves it.
   */
  staged?: boolean;
  /** The trade's stages; the row's next step is then the next stage. */
  stages?: readonly TradeStage[] | null;
}) {
  const permissionUser = { role, permissions };
  // A business with trade stages offers the next stage; one that is staged
  // without its stages to hand offers nothing rather than a repair step.
  const rowMove = (job: JobRow): { from: JobStatus; to: JobStatus; label: string; toStage?: string } | null =>
    stages && stages.length > 0
      ? quickStageMoveFor(stages, job, permissionUser)
      : staged
        ? null
        : quickMoveFor(job, permissionUser);
  const canSeeClient = role !== "TECHNICIAN_EXTERNAL";
  const canSeeCost =
    can.viewApprovedCost(permissionUser)
    || can.reviewExternalBills(permissionUser)
    || can.approveInvoices(permissionUser);
  const canSeeAssignment = can.assignJobs(permissionUser) || role === "ADMIN" || role === "OPS";
  const canEditPage = role !== "TECHNICIAN_EXTERNAL" && !can.createJob(permissionUser);
  const canManagePricing = can.approveInvoices(permissionUser);
  const canUseJobCards = can.generateJobCards(permissionUser);
  const canUseQuotations = role !== "TECHNICIAN_EXTERNAL" && (["ADMIN", "OPS", "TECHNICIAN_INTERNAL"].includes(role) || can.viewFinancials(permissionUser));
  const canUseInvoices = role !== "TECHNICIAN_EXTERNAL" && can.approveInvoices(permissionUser);
  const showClientFacingCostOnly =
    (can.viewApprovedCost(permissionUser) || canManagePricing)
    && !can.reviewExternalBills(permissionUser);

  const hasPagination = typeof total === "number" && typeof page === "number" && typeof totalPages === "number";

  // Derive the page size from the range the caller computed so the shared
  // pagination footer reproduces identical "start–end of total" numbers.
  const derivedPageSize = hasPagination
    ? (pageSize ??
        Math.max(
          1,
          page! > 1 ? Math.round(((pageStart ?? 1) - 1) / (page! - 1)) : (pageEnd ?? total ?? 1),
        ))
    : 0;

  /** Shared row-actions dropdown (desktop + mobile). */
  function jobActionsMenu(job: JobRow, nextStep?: React.ReactNode) {
    // The job page's rule, so the menu and the page agree on when a quote exists.
    const canDownloadQuotation = canUseQuotations && canGenerateQuotationForStatus(job.status);
    const canDownloadInvoice = canUseInvoices && invoiceStatuses.has(job.status);
    return (
      <RowActionsMenu label={`More actions for ${job.jobNumber}`}>
        {canSeeClient ? <ContactMenuItems phone={job.clientPhone} email={job.clientEmail} /> : null}
        {canSeeClient && (job.clientPhone || job.clientEmail) ? <MenuSection label="This job" /> : null}
        <div className="py-1 text-left">
          {nextStep}
          <MenuActionLink href={`/jobs/${linkRef(job.jobNumber, job.id)}`} icon="open">Open job</MenuActionLink>
          {canEditPage ? (
            <MenuActionLink href={`/jobs/${linkRef(job.jobNumber, job.id)}/edit${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`} icon="edit">
              Edit job
            </MenuActionLink>
          ) : null}
          {canUseJobCards ? (
            <MenuActionLink href={`/api/jobs/${job.id}/job-card?download=1`} external icon="job" tone="accent">
              Download job card
            </MenuActionLink>
          ) : null}
          {canDownloadQuotation ? (
            <MenuActionLink href={`/api/jobs/${job.id}/quotation?download=1`} external icon="quote" tone="accent">
              Download quotation
            </MenuActionLink>
          ) : null}
          {canDownloadInvoice ? (
            <MenuActionLink href={`/api/jobs/${job.id}/invoice?download=1`} external icon="invoice" tone="accent">
              Download invoice
            </MenuActionLink>
          ) : null}
          {canDelete && deleteAction ? (
            <form action={deleteAction} className="border-t border-[var(--line)] px-3 py-2">
              <input type="hidden" name="id" value={job.id} />
              <button className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 hover:text-red-700">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v5" /><path d="M14 11v5" />
                </svg>
                Delete job
              </button>
            </form>
          ) : null}
        </div>
      </RowActionsMenu>
    );
  }

  const columns: DataTableColumn<JobRow>[] = [
    {
      key: "device",
      header: staged ? itemLabel : "Device",
      sortKey: "device",
      cell: (job) => (
        <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--panel-strong)] text-[var(--ink-muted)] [&_svg]:h-4 [&_svg]:w-4">
            <DeviceIcon type={staged ? "OTHER" : job.deviceType} />
          </span>
          <span className="min-w-0">
            <span className="block max-w-[12rem] truncate 2xl:max-w-[15rem] font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">
              {deviceName(job.brand, job.model) ?? (deviceLabel[job.deviceType] ?? job.deviceType)}
            </span>
            <span title={job.issue || undefined} className="block max-w-[12rem] truncate 2xl:max-w-[15rem] text-[0.75rem] text-[var(--ink-muted)]">
              {job.issue || (deviceLabel[job.deviceType] ?? job.deviceType)}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: "jobNumber",
      header: "Job",
      // One line: allowed to break anywhere, the table squeezed the column to
      // a character and printed "EIS-" above "5/2025/0003". The longest
      // number in use (EIS/JOB/2026/12/0001) is about 145px.
      headerClassName: "hidden xl:table-cell",
      className: "hidden xl:table-cell",
      sortKey: "job_number",
      sortFirst: "desc",
      cell: (job) => (
        <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono block whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]">
          {docNo(job.jobNumber)}
        </Link>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortKey: "status",
      cell: (job) => <JobStatusBadge status={job.status} label={job.stageLabel ?? undefined} staged={staged} />,
    },
    ...(canSeeClient
      ? [{
          key: "client",
          header: "Client",
          sortKey: "client",
          cell: (job: JobRow) => (
            <div className="min-w-0">
              <p className="max-w-[10rem] truncate text-[var(--ink)] 2xl:max-w-[13rem]">{job.clientName ?? <span className="text-[var(--ink-muted)]">—</span>}</p>
              {job.clientContact ? <p className="max-w-[10rem] truncate text-[0.75rem] text-[var(--ink-muted)] 2xl:max-w-[13rem]">{job.clientContact}</p> : null}
              {job.clientPhone ? <PhoneLinks phone={job.clientPhone} /> : null}
            </div>
          ),
        }]
      : []),
    ...(canSeeAssignment
      ? [{
          key: "assigned",
          header: staged ? workerLabel : "Technician",
          headerClassName: "hidden 2xl:table-cell",
          className: "hidden 2xl:table-cell",
          cell: (job: JobRow) =>
            job.assignedTo ? (
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-[0.6875rem] font-bold text-[var(--accent)]">
                  {job.assignedTo.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[9rem] truncate text-[var(--ink-muted)]">{job.assignedTo}</span>
              </div>
            ) : (
              <span className="text-[var(--ink-muted)]">—</span>
            ),
        }]
      : []),
    {
      key: "received",
      header: "Received",
      headerClassName: "hidden 2xl:table-cell",
      className: "hidden whitespace-nowrap text-[var(--ink-muted)] 2xl:table-cell",
      cell: (job) => formatEATDate(job.receivedAt),
    },
    {
      key: "age",
      header: "Waiting",
      sortKey: "age",
      sortFirst: "desc",
      className: "whitespace-nowrap",
      cell: (job) => <AgeBadge receivedAt={job.receivedAt} status={job.status} />,
    },
    {
      key: "flag",
      header: "Flag",
      headerClassName: "hidden 2xl:table-cell",
      className: "hidden 2xl:table-cell",
      cell: (job) => {
        const flagCfg = getJobListFlag(job, canManagePricing, baseCurrency, staged);
        return (
          <div className="flex flex-wrap items-center gap-1">
            {flagCfg && (
              <span className={`text-[0.75rem] font-semibold ${flagTextClass(flagCfg.badge)}`}>
                {flagCfg.label}
              </span>
            )}
            {!flagCfg && <span className="text-[var(--ink-muted)]">—</span>}
          </div>
        );
      },
    },
    ...(canSeeCost
      ? [{
          key: "cost",
          header: showClientFacingCostOnly ? "Balance" : staged ? "Outside work cost" : "Outside repair cost",
          align: "right" as const,
          // The header may wrap: on one line it was the widest column and,
          // with the job number kept whole, pushed the table 15px past its
          // frame at 1280.
          headerClassName: "hidden !whitespace-normal xl:table-cell",
          className: "hidden whitespace-nowrap xl:table-cell",
          cell: (job: JobRow) => {
            if (showClientFacingCostOnly) {
              if (job.clientPaid) return <span className="font-semibold text-emerald-600">Paid</span>;
              // The invoice balance when there is one, else the bill.
              const balance = typeof job.clientOwed === "number" ? job.clientOwed : job.clientBill;
              return typeof balance === "number" && balance > 0
                ? <span className="font-semibold text-amber-600">{formatMoney(balance, baseCurrency)}</span>
                : <span className="font-normal text-[var(--ink-muted)]">—</span>;
            }
            return job.externalTechBill
              ? <span className="font-semibold text-[var(--ink)]">{formatMoney(job.externalTechBill, baseCurrency)}</span>
              : <span className="font-normal text-[var(--ink-muted)]">—</span>;
          },
        }]
      : []),
  ];

  return (
    <div className="space-y-2">
      <DataTable
        frameless
        className="dc-card overflow-hidden xl:overflow-clip"
        stickyHeader
        sort={sort}
        rows={jobs}
        getRowKey={(job) => job.id}
        columns={columns}
        empty={staged ? "No jobs found" : "No repairs found"}
        pagination={
          hasPagination
            ? {
                page: page!,
                pageSize: derivedPageSize,
                total: total!,
                unit: "jobs",
                hrefForPage:
                  hrefForPage ?? ((p) => (p < page! ? (prevPageHref ?? "#") : (nextPageHref ?? "#"))),
                hrefForSize,
              }
            : undefined
        }
        actions={(job) => {
          const move = rowMove(job);
          // The next step leads the row menu. Floating beside it on hover, it
          // covered the Outside repair cost; a column of its own pushed the
          // table past the edge on laptop screens.
          return jobActionsMenu(
            job,
            move ? <QuickStatusButton jobId={job.id} jobNumber={job.jobNumber} from={move.from} to={move.to} label={move.label} toStage={move.toStage} /> : undefined,
          );
        }}
        renderMobileCard={(job) => {
          const flagCfg = getJobListFlag(job, canManagePricing, baseCurrency, staged);

          // Compute cost value once
          const costValue = canSeeCost
            ? showClientFacingCostOnly
              ? job.clientBill && ["READY_FOR_PICKUP", "DELIVERED", "COMPLETED", "CLOSED"].includes(job.status)
                ? formatMoney(job.clientBill, baseCurrency)
                : null
              : job.externalTechBill
                ? formatMoney(job.externalTechBill, baseCurrency)
                : null
            : null;

          // Compute age days for "X days remaining" badge
          const ageDays = Math.floor((Date.now() - job.receivedAt.getTime()) / 86_400_000);
          const isActive = isOpenJobStatus(job.status);

          const name = deviceName(job.brand, job.model) ?? deviceLabel[job.deviceType] ?? job.deviceType;
          // The device type is already implied by the device name ("Samsung
          // Galaxy Tab S8" says tablet), and repeating it here is what pushed the
          // client name — the thing people actually scan for — off the row.
          const metaClient = canSeeClient && job.clientName ? job.clientName : null;

          // Overdue by the one rule, worked out on the server (lib/jobs/overdue.ts).
          const isOverdue = Boolean(job.overdue);
          // Enhancement 6: last-updated staleness (show when not updated in 48h+)
          const updatedAgo = job.updatedAt
            ? Math.floor((Date.now() - new Date(job.updatedAt).getTime()) / 3600000)
            : null;
          const showStale = updatedAgo !== null && updatedAgo >= 48 && isActive;

          return (
            // No red rail: an overdue row already says so with its red age.
            <div className="relative">
              {/* Link WRAPS the content so taps always fire navigation */}
              {/* No avatar: a green "S" beside the word "Samsung" carried nothing,
                  and its 40px plus the gap was exactly the width the device and
                  client names were being clipped by. */}
              <Link
                href={`/jobs/${linkRef(job.jobNumber, job.id)}`}
                // pr clears the absolutely-positioned actions menu. At pr-14 the
                // status badge finished 4px from it, close enough that a thumb
                // aiming at one hits the other.
                className="block px-4 py-3 pr-[4.75rem] active:bg-[var(--panel-strong)]/60 lg:pr-32"
                aria-label={`Open job ${job.jobNumber}`}
              >
                <div className="min-w-0">
                  {/* Line 1: device, allowed a second line rather than clipped. */}
                  <div className="flex items-start justify-between gap-3">
                    <p className="line-clamp-2 text-[0.875rem] font-bold leading-snug text-[var(--ink)]">{name}</p>
                    <div className="flex shrink-0 items-baseline gap-1.5">
                      {/* Money and time sit together here. The flag lived on line
                          two, where "Unpaid UGX 234,567" left four characters of
                          the client name. It also carries the amount already, so
                          the separate cost figure would only repeat it. */}
                      {flagCfg ? (
                        // Text in the flag's colour, not another boxed pill: the
                        // status on the line below is the row's one badge.
                        <span className={`text-[0.75rem] font-semibold ${flagTextClass(flagCfg.badge)}`}>
                          {flagCfg.label}
                        </span>
                      ) : costValue ? (
                        <span className="text-[0.75rem] font-black tabular-nums text-[var(--ink)]">{costValue}</span>
                      ) : null}
                      {isActive ? (
                        // Age stays quiet until it is actually a problem, so the
                        // row carries one colour signal instead of a gradient of
                        // green/amber/red competing with the status pill. Overdue
                        // agrees with the red rail on the left edge.
                        <span
                          className={`text-[0.75rem] font-bold tabular-nums ${isOverdue ? "text-red-500" : "text-[var(--ink-muted)]"}`}
                        >
                          {job.repairTimeline ?? `${ageDays}d`}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Line 2: who it belongs to, then the one coloured element. */}
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <p className="min-w-0 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                      {metaClient ? `${metaClient}, ` : null}
                      {/* Whole or not at all: "EIS-" alone on a line read as a fragment. */}
                      <span className="whitespace-nowrap">{docNo(job.jobNumber)}</span>
                      {showStale && (
                        <span className="ml-1 text-amber-600 dark:text-amber-400">· no update {formatElapsedHours(updatedAgo)}</span>
                      )}
                    </p>
                    <div className="shrink-0">
                      <JobStatusBadge status={job.status} label={job.stageLabel ?? undefined} staged={staged} />
                    </div>
                  </div>
                </div>
              </Link>

              {/* The client's number as a call link, outside the row link so a tap
                  dials instead of opening the job. */}
              {canSeeClient && job.clientPhone ? (
                <div className="-mt-2 px-4 pb-2 pr-[4.75rem] lg:hidden">
                  <PhoneLinks phone={job.clientPhone} />
                </div>
              ) : null}

              {/* The row's one-click next step, through the job page's status change. */}
              {(() => {
                const move = rowMove(job);
                return move ? (
                  <div className="-mt-1 flex px-4 pb-3 lg:hidden">
                    <QuickStatusButton jobId={job.id} jobNumber={job.jobNumber} from={move.from} to={move.to} label={move.label} toStage={move.toStage} variant="card" />
                  </div>
                ) : null;
              })()}

              {/* Mobile row action menu */}
              {/* Always: the menu opens the job, and calls the client where allowed. */}
              <div className="pointer-events-auto absolute right-4 top-1/2 -translate-y-1/2 lg:hidden">
                {jobActionsMenu(job)}
              </div>
            </div>
          );
        }}
      />

      {/* Footer counts (previously the header bar / mobile footer) */}
      {jobs.length > 0 && !hasPagination ? (
        <p className="hidden px-1 text-[0.8125rem] text-[var(--ink-muted)] lg:block">
          <span className="font-bold text-[var(--ink)]">{jobs.length}</span> jobs
        </p>
      ) : null}
      {jobs.length > 0 ? (
        <p className="px-1 text-center text-[0.8125rem] text-[var(--ink-muted)] lg:hidden">
          {total != null ? `${total} ${staged ? "job" : "repair"}${total !== 1 ? "s" : ""}` : `${jobs.length} shown`}
        </p>
      ) : null}
    </div>
  );
}
