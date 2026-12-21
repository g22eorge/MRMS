// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used on
// every other document list page.
export const dynamic = "force-dynamic";

import { staffStatusLabel } from "@/lib/trades/status-words";
import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { endOfMonthIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";


import { JobStatusBadge } from "@/components/jobs/JobStatusBadge";
import { CopyButton } from "@/components/shared/CopyButton";
import { RowActionsMenu, MenuSection, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DocumentPreviewButton } from "@/components/documents/DocumentPreviewButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { DataTable } from "@/components/ui/DataTable";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { requireModule, OrgModule } from "@/lib/module-access";
import { formatEATDate } from "@/lib/date-eat";
import { normalizeJobStatus, type JobStatus } from "@/lib/job-status";

import { clientDisplayName } from "@/lib/client-name";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { listHref, periodFilter as periodFilter_ } from "@/lib/documents/list-query";
function DeviceIcon({ type }: { type: string }) {
  const cls = "inline-block h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]";
  switch (type) {
    case "PHONE_ANDROID":
    case "PHONE_IPHONE":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>
        </svg>
      );
    case "TABLET":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>
        </svg>
      );
    case "WINDOWS_PC":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
        </svg>
      );
    case "MAC":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55A1 1 0 0 1 20.38 20H3.62a1 1 0 0 1-.9-1.45L4 16"/>
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
        </svg>
      );
  }
}

type SearchParams = { q?: string; status?: string; period?: string; page?: string; size?: string };

import { PAGE_SIZE, PAGE_SIZES, parsePageSize } from "@/lib/pagination";
import { icontains } from "@/lib/db/search";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";

export default async function JobCardsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  if (!pageAdmits("/documents/job-cards", user)) redirect("/dashboard");
  await requireModule(OrgModule.JOBS);

  const { q, status: statusFilter, period: periodFilter = "all", page: pageParam, size: sizeParam } = await searchParams;
  const listQuery = { q: q ?? "", status: statusFilter ?? "", period: periodFilter };
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const pageSize = parsePageSize(sizeParam);
  const now = new Date();
  const tz = await loadOrgZone(orgId);
  const thisMonthStart = startOfMonthIn(now, tz);
  const lastMonthStart = startOfMonthIn(now, tz, -1);
  const lastMonthEnd = endOfMonthIn(now, tz, -1);

  const where = {
    orgId,
    ...branchWhere(user),
    ...(statusFilter ? { status: statusFilter as never } : {}),
    ...(periodFilter === "this_month" ? { receivedAt: { gte: thisMonthStart } } : {}),
    ...(periodFilter === "last_month" ? { receivedAt: { gte: lastMonthStart, lte: lastMonthEnd } } : {}),
    ...(q
      ? {
          OR: [
            { jobNumber: icontains(q) },
            { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
            { brand: icontains(q) },
            { model: icontains(q) },
          ],
        }
      : {}),
  };

  const [jobs, total, statusCounts] = await Promise.all([
    prisma.job.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        jobNumber: true,
        status: true,
        brand: true,
        model: true,
        deviceType: true,
        issueDescription: true,
        receivedAt: true,
        client: { select: { fullName: true, phone: true, email: true, organization: true } },
      },
    }),
    prisma.job.count({ where }),
    prisma.job.groupBy({ by: ["status"], _count: { status: true }, where }),
  ]);

  const byStatus = Object.fromEntries(statusCounts.map((c) => [c.status, c._count.status]));

  // Preserve filters across pages.
  function sizeHref(targetSize: number) {
    const sp = new URLSearchParams({
      ...(q ? { q } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(periodFilter && periodFilter !== "all" ? { period: periodFilter } : {}),
      ...(targetSize !== PAGE_SIZE ? { size: String(targetSize) } : {}),
    });
    const qs = sp.toString();
    return qs ? `/documents/job-cards?${qs}` : "/documents/job-cards";
  }

  function pageHref(targetPage: number) {
    const params = new URLSearchParams({
      ...(q ? { q } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(periodFilter && periodFilter !== "all" ? { period: periodFilter } : {}),
      ...(pageSize !== PAGE_SIZE ? { size: String(pageSize) } : {}),
      ...(targetPage > 1 ? { page: String(targetPage) } : {}),
    });
    const qs = params.toString();
    return qs ? `/documents/job-cards?${qs}` : "/documents/job-cards";
  }

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  const STATUS_OPTIONS = [
    "RECEIVED",
    "DIAGNOSING",
    "AWAITING_APPROVAL",
    "IN_REPAIR",
    "READY_FOR_PICKUP",
    "COMPLETED",
  ];

  const rowActions = (job: (typeof jobs)[number]) => {
    const jobUrl = `${appUrl}/jobs/${job.id}`;
    const clientPhone = job.client.phone.replace(/\D/g, "");
    const waPhone = clientPhone.startsWith("0") ? "256" + clientPhone.slice(1) : clientPhone;
    const waText = encodeURIComponent(
      `Hi ${job.client.fullName}, your device${shownDeviceName(job.brand, job.model) ? ` (${shownDeviceName(job.brand, job.model)})` : ""} has been received at our workshop.\n\nJob #: ${job.jobNumber}\nIssue noted: ${job.issueDescription.slice(0, 80)}${job.issueDescription.length > 80 ? "…" : ""}\n\nWe'll update you as soon as diagnosis is complete.`,
    );
    return (
      <>
        <RowActionsMenu label="Job card actions">
          <ContactMenuItems phone={job.client.phone} email={job.client.email} whatsapp={false} />
          <MenuSection label="This job card" />
          <MenuActionLink href={`/jobs/${linkRef(job.jobNumber, job.id)}`} icon="open">Open job</MenuActionLink>
          <DocumentPreviewButton pdfUrl={`/api/jobs/${job.id}/job-card`} title={`Job card ${job.jobNumber}`} />
          <MenuActionLink href={`/api/jobs/${job.id}/job-card?download=1`} external icon="job" tone="accent">
            Download PDF
          </MenuActionLink>
          <MenuActionLink href={`https://wa.me/${waPhone}?text=${waText}`} external icon="whatsapp" tone="success">
            Send by WhatsApp
          </MenuActionLink>
          <div className="px-3 py-1.5">
            <CopyButton
              text={jobUrl}
              label="Copy job link"
              title="Copy job page link"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[0.75rem] font-medium text-[var(--ink)] transition hover:bg-[var(--panel-strong)]"
            />
          </div>
        </RowActionsMenu>
      </>
    );
  };

  return (
    <section className="space-y-4">

      {/* Action row */}
      <PageHeader
        actions={canFollow("/jobs/new", user) ? (
          <Link
            href="/jobs/new"
            className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold"
          >
            New job
          </Link>
          ) : undefined
        }
        kpis={[
          { label: "Showing", value: total, sub: "job cards" },
          { label: sw.staged ? "In progress" : "In repair", value: byStatus.IN_REPAIR ?? 0, sub: `active ${sw.works}` },
          { label: sw.staged ? "Ready" : "Ready pickup", value: byStatus.READY_FOR_PICKUP ?? 0, sub: sw.staged ? "to hand over" : "awaiting collection", tone: (byStatus.READY_FOR_PICKUP ?? 0) > 0 ? "good" as const : "neutral" as const },
          { label: "Awaiting approval", value: byStatus.AWAITING_APPROVAL ?? 0, sub: "need decision", tone: (byStatus.AWAITING_APPROVAL ?? 0) > 0 ? "warn" as const : "neutral" as const },
        ]}
      />

      <DocListToolbar
        action="/documents/job-cards"
        q={q ?? ""}
        hidden={{ status: statusFilter ?? "", period: periodFilter !== "all" ? periodFilter : "" }}
        clearHref={listHref("/documents/job-cards", listQuery, { q: "" })}
        label="Search job cards"
        placeholder={`Search job #, client, ${sw.item}…`}
        phonePlaceholder="Search job cards"
        navLabel="Status"
        tabs={[
          { key: "all", label: "All", href: listHref("/documents/job-cards", listQuery, { status: "" }), active: !statusFilter },
          ...STATUS_OPTIONS.map((st) => ({
            key: st,
            label: sw.staged ? staffStatusLabel(st as JobStatus, "staged") : st.charAt(0) + st.slice(1).toLowerCase().replaceAll("_", " "),
            href: listHref("/documents/job-cards", listQuery, { status: st }),
            active: statusFilter === st,
          })),
        ]}
        filters={[periodFilter_("/documents/job-cards", listQuery, periodFilter)]}
      />

      {/* Table */}
      <DataTable stickyHeader
        rows={jobs}
        getRowKey={(job) => job.id}
        empty={q || statusFilter ? "No jobs match your filter." : "No jobs yet. Create a job first."}
        pagination={{ page, pageSize, total, hrefForPage: pageHref, hrefForSize: sizeHref, unit: "job cards" }}
        columns={[
          {
            key: "job",
            header: "Job",
            cell: (job) => (
              <>
                <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono font-semibold text-[var(--accent)] hover:underline">
                  {docNo(job.jobNumber)}
                </Link>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] sm:hidden">{clientDisplayName(job.client)}</p>
              </>
            ),
          },
          {
            key: "client",
            header: "Client",
            headerClassName: "hidden sm:table-cell",
            className: "hidden sm:table-cell",
            cell: (job) => (
              <>
                <p className="font-medium text-[var(--ink)]">{clientDisplayName(job.client)}</p>
                <PhoneLinks phone={job.client.phone} />
              </>
            ),
          },
          {
            key: "device",
            header: sw.staged ? sw.Item : "Device",
            headerClassName: "hidden md:table-cell",
            className: "hidden md:table-cell",
            cell: (job) => (
              <span className="inline-flex items-center gap-1.5">
                <DeviceIcon type={sw.staged ? "OTHER" : job.deviceType} />
                <span className="text-[var(--ink)]">{shownDeviceName(job.brand, job.model) || (sw.staged ? sw.Item : "Device")}</span>
              </span>
            ),
          },
          {
            key: "status",
            header: "Status",
            cell: (job) => <JobStatusBadge status={normalizeJobStatus(job.status as never)} />,
          },
          {
            key: "received",
            header: "Received",
            headerClassName: "hidden lg:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] lg:table-cell",
            cell: (job) => formatEATDate(job.receivedAt),
          },
        ]}
        actions={rowActions}
        renderMobileCard={(job) => (
          <div className="flex items-center gap-2 px-4 py-2.5">
            <div className="min-w-0 flex-1">
            <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="block min-w-0 py-1 active:opacity-70">
              <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="mono font-semibold text-[var(--accent)] [overflow-wrap:anywhere]">{docNo(job.jobNumber)}</span>
                <JobStatusBadge status={normalizeJobStatus(job.status as never)} />
              </span>
              <span className="mt-1 block text-[0.8125rem] font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{clientDisplayName(job.client)}</span>
              <span className="block text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                {shownDeviceName(job.brand, job.model) || (sw.staged ? sw.Item : "Device")}, received {formatEATDate(job.receivedAt)}
              </span>
            </Link>
            {/* Outside the row link, so a tap dials instead of opening the job. */}
            <PhoneLinks phone={job.client.phone} />
            </div>
            <div className="flex shrink-0 items-center gap-1">{rowActions(job)}</div>
          </div>
        )}
      />
    </section>
  );
}
