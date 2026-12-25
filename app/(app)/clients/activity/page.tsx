export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";

import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { MenuActionLink, MenuSection, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { CLIENT_STAGES, LOST_MONTHS, QUIET_MONTHS, parseClientStage, type ClientStage } from "@/lib/clients/stage-rules";
import { clientWeek, stagedClients } from "@/lib/clients/stages";
import { formatEATDocDate } from "@/lib/date-eat";
import { orgDb } from "@/lib/db";
import { icontains } from "@/lib/db/search";
import { PAGE_SIZE, pageHrefBuilder, paginationView, parsePage, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { can } from "@/lib/permissions";
import { shortId } from "@/lib/routing/short-ref";
import { getCurrentUserRole } from "@/lib/session";

const PATH = "/clients/activity";
const TAB: Record<ClientStage, string> = { quiet: "Going quiet", lost: "Lost", new: "New", active: "Active" };
const NONE: Record<ClientStage, string> = {
  quiet: "Nobody is going quiet.",
  lost: `Every client has been in within ${LOST_MONTHS} months.`,
  new: "No new clients in the last month.",
  active: `No other clients have been in within ${QUIET_MONTHS} months.`,
};

type SearchParams = { q?: string; stage?: string; page?: string; size?: string };

/** Who is new, active, going quiet or lost, and how to reach them. */
export default async function ClientActivityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await getCurrentUserRole();
  if (!user.orgId || !can.viewClientInfo(user)) redirect("/dashboard");

  const filters = await searchParams;
  const stage = parseClientStage(filters.stage);
  const q = filters.q?.trim() ?? "";
  const pageSize = parsePageSize(filters.size);
  const now = new Date();
  const db = orgDb(user.orgId);

  const everyone = await stagedClients(user.orgId, now);
  const week = clientWeek(everyone, now);
  const count = (s: ClientStage) => everyone.filter((c) => c.stage === s).length;

  const matches = q
    ? new Set((await db.client.findMany({
        where: { OR: [{ fullName: icontains(q) }, { phone: icontains(q) }, { organization: icontains(q) }] },
        select: { id: true },
      })).map((c) => c.id))
    : null;
  // Whoever came most often first: they are the ones worth a call.
  const listed = everyone
    .filter((c) => c.stage === stage && (!matches || matches.has(c.clientId)))
    .sort((a, b) => b.visits - a.visits || b.last.getTime() - a.last.getTime());
  const view = paginationView(parsePage(filters.page), listed.length, pageSize);
  const shown = listed.slice(view.skip, view.skip + view.take);
  const people = new Map((await db.client.findMany({
    where: { id: { in: shown.map((c) => c.clientId) } },
    select: { id: true, fullName: true, organization: true, phone: true, email: true },
  })).map((c) => [c.id, c]));
  const rows = shown.flatMap((c) => {
    const client = people.get(c.clientId);
    return client ? [{ ...client, last: c.last, visits: c.visits }] : [];
  });
  type ActivityRow = (typeof rows)[number];

  const kept = { q, stage: stage === "quiet" ? "" : stage, size: pageSize !== PAGE_SIZE ? pageSize : "" };
  const stageHref = (s: ClientStage) => pageHrefBuilder(PATH, { ...kept, stage: s === "quiet" ? "" : s })(1);

  const rowMenu = (client: ActivityRow) => (
    <RowActionsMenu label={`Actions for ${clientDisplayName(client)}`}>
      <ContactMenuItems phone={client.phone} email={client.email} />
      <MenuSection label="Next step" />
      <div className="py-1 text-left">
        <MenuActionLink href={`/clients/${shortId(client.id)}`} icon="open">Open</MenuActionLink>
      </div>
    </RowActionsMenu>
  );

  return (
    <section className="space-y-4">
      <StatCards
        phone="compact"
        columns={4}
        cards={[
          { key: "quiet", label: "Going quiet", value: count("quiet"), tone: "warn", sub: `Last in ${QUIET_MONTHS} to ${LOST_MONTHS} months ago. ${week.quietThisWeek} this week`, muted: count("quiet") === 0 },
          { key: "lost", label: "Lost", value: count("lost"), sub: `Not in for ${LOST_MONTHS} months or more`, muted: count("lost") === 0 },
          { key: "new", label: "New", value: count("new"), tone: "good", sub: `First came in the last month. ${week.newThisWeek} this week`, muted: count("new") === 0 },
          { key: "active", label: "Active", value: count("active"), tone: "accent", sub: `In within ${QUIET_MONTHS} months, or work open now`, muted: count("active") === 0 },
        ]}
      />

      <DocListToolbar
        action={PATH}
        q={q}
        hidden={{ stage: kept.stage, size: String(kept.size) }}
        clearHref={pageHrefBuilder(PATH, { ...kept, q: "" })(1)}
        label="Search clients"
        placeholder="Search name or phone"
        navLabel="Filter clients"
        tabs={CLIENT_STAGES.map((s) => ({ key: s, label: TAB[s], count: count(s), href: stageHref(s), active: s === stage }))}
      />

      <DataTable
        stickyHeader
        rows={rows}
        getRowKey={(client) => client.id}
        empty={q ? "No clients match." : NONE[stage]}
        renderMobileCard={(client) => (
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/clients/${shortId(client.id)}`} className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                  {clientDisplayName(client)}
                </Link>
                <span className="shrink-0 text-[0.8125rem] tabular-nums text-[var(--ink-muted)]">{formatEATDocDate(client.last)}</span>
              </div>
              {clientContactName(client) ? (
                <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{clientContactName(client)}</p>
              ) : null}
              <div className="mt-1"><PhoneLinks phone={client.phone} /></div>
            </div>
            <div className="shrink-0">{rowMenu(client)}</div>
          </div>
        )}
        columns={[
          {
            key: "client",
            header: "Client",
            cell: (client) => (
              <div className="min-w-0">
                <Link href={`/clients/${shortId(client.id)}`} className="block truncate font-semibold text-[var(--ink)] hover:underline">
                  {clientDisplayName(client)}
                </Link>
                {clientContactName(client) ? (
                  <p className="max-w-[22rem] truncate text-[0.75rem] text-[var(--ink-muted)]">{clientContactName(client)}</p>
                ) : null}
              </div>
            ),
          },
          { key: "phone", header: "Phone", className: "whitespace-nowrap", cell: (client) => <PhoneLinks phone={client.phone} /> },
          { key: "last", header: "Last came in", className: "whitespace-nowrap tabular-nums", cell: (client) => formatEATDocDate(client.last) },
          { key: "visits", header: "Times in all", align: "right", className: "whitespace-nowrap tabular-nums", cell: (client) => client.visits },
        ]}
        actions={(client) => rowMenu(client)}
      />

      <TablePagination
        page={view.page}
        totalPages={view.totalPages}
        rangeStart={view.rangeStart}
        rangeEnd={view.rangeEnd}
        total={view.total}
        unit="clients"
        hrefForPage={pageHrefBuilder(PATH, kept)}
        pageSize={pageSize}
        hrefForSize={sizeHrefBuilder(PATH, kept)}
      />
    </section>
  );
}
