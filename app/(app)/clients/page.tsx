export const dynamic = "force-dynamic";

import { planClientTidy, tidyClientNames } from "@/lib/names/tidy";
import { shortId } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { JobStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";


import { can } from "@/lib/permissions";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { DisclosureProvider, DisclosureTrigger, DisclosurePanel, DisclosureClose } from "@/components/shared/DisclosureRegion";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { orgDb } from "@/lib/db";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { getCurrentUserRole } from "@/lib/session";
import { formatEATDocDate } from "@/lib/date-eat";

// "6 Dec 2026", not 06/12/2026.
const plainDate = (value: Date | string) => formatEATDocDate(new Date(value));
import { assertOrgCanMutate } from "@/lib/org-write";
import { getOrgModules } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { NameTidySection } from "@/components/shared/NameTidySection";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { canFollow } from "@/lib/nav/page-guards";
import { recordAudit } from "@/lib/audit/record";
import { normalizePhoneForStorage, phoneLookupVariants } from "@/lib/phone";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { prisma, type Row } from "@/lib/prisma";
const createClientSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the client's name"),
  phone: z.string().min(3),
  // Validated, because this address is what "Send email" and every emailed
  // document go to. An unchecked string here fails silently at delivery time,
  // long after whoever typed it has moved on.
  email: z.string().email().optional().or(z.literal("")),
  organization: z.string().optional(),
  address: z.string().optional(),
  accountNumber: z.string().optional(),
});

type SearchParams = {
  q?: string;
  segment?: string;
  page?: string;
  size?: string;
  createError?: string;
  error?: string;
};

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await getCurrentUserRole();
  const db = orgDb(user.orgId);
  if (!can.viewClientInfo(user)) {
    redirect("/dashboard");
  }
  // Every business has customers; only one with the repair module has jobs to
  // count against them. Without it the job figures, filters and column go.
  const modules = user.orgId ? await getOrgModules(user.orgId) : null;
  const hasJobs = modules?.has("JOBS") ?? true;
  const hasSales = modules?.has("SALES") ?? true;

  const filters = await searchParams;
  const page = parsePage(filters.page);
  const pageSize = parsePageSize(filters.size);
  const segment = filters.segment ?? "all";

  const where: Prisma.ClientWhereInput = {
    ...(filters.q
      ? {
          OR: [
            { fullName: icontains(filters.q) },
            { phone: icontains(filters.q) },
            { email: icontains(filters.q) },
            { organization: icontains(filters.q) },
            { address: icontains(filters.q) },
          ],
        }
      : {}),
  };

  const now = new Date();
  const tz = await loadOrgZone(user.orgId);
  const monthStart = startOfMonthIn(now, tz);

  // Build segment filter for the DB query
  const segmentWhere: Prisma.ClientWhereInput =
    segment === "active" ? { jobs: { some: {} } }
    : segment === "new"  ? { jobs: { none: {} } }
    : segment === "high" ? { jobs: { some: {} } } // further filtered below
    : {};

  const pagedWhere: Prisma.ClientWhereInput = { ...where, ...segmentWhere };

  const [matchingClients, total, totalClients, activeClients, newClients, _withManyJobs, kpiNewThisMonth, kpiWithActiveJobs, kpiWithOrg] = await Promise.all([
    db.client.findMany({
      where: pagedWhere,
      include: { _count: { select: { jobs: true } } },
      orderBy: { updatedAt: "desc" },
      // The "Top" segment cannot be expressed in `where` — Prisma has no
      // comparison on a relation count — so it is narrowed to >= 3 jobs after
      // the query. Paginating first therefore filtered within a page: page one
      // showed whichever few of its twenty qualified, later pages could be
      // empty, and the footer counted every client with any job at all. For
      // that segment the slice is taken after the filter instead, below.
      ...(segment === "high" ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
    }),
    db.client.count({ where: pagedWhere }).catch(() => 0),
    db.client.count().catch(() => 0),
    db.client.count({ where: { jobs: { some: {} } } }).catch(() => 0),
    db.client.count({ where: { jobs: { none: {} } } }).catch(() => 0),
    db.client.count({ where: { jobs: { some: {} } } }).catch(() => 0), // approx for "high" tab badge
    // "New this month" = created this month AND no job history from before this month.
    // Guards against bulk-imported clients whose createdAt was set at import time
    // but who came with historical jobs (they aren't "new").
    db.client.count({
      where: {
        createdAt: { gte: monthStart },
        jobs: { none: { receivedAt: { lt: monthStart } } },
      },
    }).catch(() => 0),
    db.client.count({ where: { jobs: { some: { status: { notIn: [JobStatus.COMPLETED, JobStatus.CLOSED] } } } } }).catch(() => 0),
    db.client.count({ where: { organization: { not: null } } }).catch(() => 0),
  ]);

  type ClientRow = Row<typeof prisma.client, {
    include: { _count: { select: { jobs: true } } };
  }>;

  // For "high" segment: the DB returned all clients with jobs, now filter locally on the page only
  const filteredClients = segment === "high"
    ? (matchingClients as ClientRow[]).filter((c) => c._count.jobs >= 3)
    : (matchingClients as ClientRow[]);

  const pageView = paginationView(
    page,
    segment === "high" ? filteredClients.length : total,
    pageSize,
  );
  const clients =
    segment === "high"
      ? filteredClients.slice(pageView.skip, pageView.skip + pageView.take)
      : filteredClients;
  // kpiTotal is the same as totalClients (total count across all segments for the KPI bar)
  const kpiTotal = totalClients;

  async function createClientAction(formData: FormData) {
    "use server";

    const { user: currentUser, orgId: createOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
    if (!(currentUser.role === "ADMIN" || currentUser.role === "OPS")) return;

    const parsed = createClientSchema.safeParse({
      fullName: String(formData.get("fullName") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      email: String(formData.get("email") ?? ""),
      organization: String(formData.get("organization") ?? ""),
      address: String(formData.get("address") ?? ""),
      accountNumber: String(formData.get("accountNumber") ?? ""),
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const field = String(firstIssue?.path[0] ?? "input");
      const msg = field === "fullName" ? "Full name must be at least 2 characters"
        : field === "phone" ? "Phone number must be at least 3 characters"
        : field === "email" ? "Enter a valid email address, or leave it blank"
        : "Invalid input";
      redirect(`/clients?createError=${encodeURIComponent(msg)}`);
    }

    const normalizedPhone = normalizePhoneForStorage(sanitizeText(parsed.data.phone));
    const orgClient = orgDb(createOrgId);
    const existingByPhone = await orgClient.client.findFirst({
      where: { phone: { in: phoneLookupVariants(normalizedPhone) } },
      select: { id: true },
    });

    if (existingByPhone) {
      redirect(`/clients?createError=${encodeURIComponent("A client with this phone number already exists")}`);
    }

    const names = tidyClientNames({
      fullName: sanitizeText(parsed.data.fullName),
      organization: sanitizeOptionalText(parsed.data.organization),
    });
    await orgClient.client.create({
      data: {
        orgId: createOrgId,
        fullName: names.fullName,
        phone: normalizedPhone,
        email: sanitizeOptionalText(parsed.data.email),
        organization: names.organization,
        address: sanitizeOptionalText(parsed.data.address),
        accountNumber: sanitizeOptionalText(parsed.data.accountNumber),
      },
    });

    revalidatePath("/clients");

    // Close the quick-create panel by returning to the base URL.
    redirect(flash("/clients", "Client created"));
  }

  async function deleteClientAction(formData: FormData) {
    "use server";

    const { user: currentUser, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    if (currentUser.role !== "ADMIN") return;

    const id = String(formData.get("id") ?? "");
    if (!id) return;

    // Invoice, Sale, Quotation and Receipt all hold clientId as onDelete:
    // SetNull, so deleting a client does not remove its financial records — it
    // silently CUTS THEM LOOSE. That is exactly how this workspace ended up with
    // dozens of invoices belonging to nobody, which had to be traced back and
    // repaired by hand. Jobs were already checked; money never was.
    const existing = await db.client.findUnique({
      where: { id },
      select: {
        fullName: true,
        organization: true,
        _count: { select: { jobs: true, invoices: true, sales: true, quotations: true } },
      },
    });
    if (!existing) return;

    const blockers: string[] = [];
    if (existing._count.jobs > 0) blockers.push(`${existing._count.jobs} repair job${existing._count.jobs === 1 ? "" : "s"}`);
    if (existing._count.invoices > 0) blockers.push(`${existing._count.invoices} invoice${existing._count.invoices === 1 ? "" : "s"}`);
    if (existing._count.sales > 0) blockers.push(`${existing._count.sales} sale${existing._count.sales === 1 ? "" : "s"}`);
    if (existing._count.quotations > 0) blockers.push(`${existing._count.quotations} quotation${existing._count.quotations === 1 ? "" : "s"}`);

    if (blockers.length) {
      // Was a bare return: the row simply stayed and nobody was told why.
      const list = blockers.length === 1
        ? blockers[0]
        : `${blockers.slice(0, -1).join(", ")} and ${blockers[blockers.length - 1]}`;
      redirect(
        `/clients?error=${encodeURIComponent(
          `${clientDisplayName(existing)} still has ${list}, so deleting would leave those records with no customer attached. Merge this client into another one instead.`,
        )}`,
      );
    }

    await db.client.delete({ where: { id } });
    revalidatePath("/clients");
  }

  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([, value]) => typeof value === "string" && value.length > 0),
  ) as Record<string, string>;
  const hasClientFilters = Boolean(filters.q || segment !== "all");

  const preservedWithoutSegment = Object.fromEntries(
    Object.entries(preserved).filter(([key]) => key !== "segment" && key !== "page"),
  ) as Record<string, string>;
  function segmentHref(next: string) {
    const params = new URLSearchParams(preservedWithoutSegment);
    if (next && next !== "all") params.set("segment", next);
    const query = params.toString();
    return query ? `/clients?${query}` : "/clients";
  }

  const clearSearchHref = (() => {
    const params = new URLSearchParams(preserved);
    params.delete("q");
    params.delete("page");
    const query = params.toString();
    return query ? `/clients?${query}` : "/clients";
  })();

  const clientFilters = {
    q: filters.q,
    segment: segment !== "all" ? segment : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const clientsHref = pageHrefBuilder("/clients", clientFilters);
  const clientsSizeHref = sizeHrefBuilder("/clients", clientFilters);

  const canAdd = user.role === "ADMIN" || user.role === "OPS";

  // Clients saved before names were tidied on save, for the "Tidy client
  // names" preview: whoever may add and edit clients may tidy them.
  const nameTidies = canAdd
    ? planClientTidy(
        await orgDb(user.orgId).client.findMany({
          select: { id: true, fullName: true, organization: true },
          orderBy: { createdAt: "desc" },
          take: 5000,
        }),
      )
    : [];

  async function tidyClientNamesAction(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!(actor.role === "ADMIN" || actor.role === "OPS")) return;
    const ids = formData.getAll("id").map(String).filter(Boolean);
    if (ids.length === 0) redirect(flash("/clients", "No names were ticked"));
    // Re-checked here, so nothing changes that the preview did not show.
    const changes = planClientTidy(
      await prisma.client.findMany({
        where: { orgId: actorOrgId, id: { in: ids } },
        select: { id: true, fullName: true, organization: true },
      }),
    );
    if (changes.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const change of changes) {
          await tx.client.updateMany({
            where: { id: change.id, orgId: actorOrgId },
            data: { fullName: change.after[0], organization: change.after[1] },
          });
        }
        await recordAudit(
          {
            orgId: actorOrgId,
            actorUserId: actor.id,
            entityType: "Client",
            entityId: "tidy-names",
            action: "CLIENT_NAMES_TIDIED",
            summary: `Tidied the names of ${changes.length} client${changes.length === 1 ? "" : "s"}`,
            before: changes.map((c) => ({ id: c.id, fullName: c.before[0], organization: c.before[1] })),
            after: changes.map((c) => ({ id: c.id, fullName: c.after[0], organization: c.after[1] })),
          },
          tx,
        );
      });
    }
    revalidatePath("/clients");
    redirect(flash("/clients", `Tidied ${changes.length} client name${changes.length === 1 ? "" : "s"}`));
  }
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const boxClass =
    "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const jobsLabel = (count: number) => `${count} ${count === 1 ? "job" : "jobs"}`;
  // The contact person and the address on one quiet line; the number has its
  // own place, as a call link.
  const contactLine = (client: ClientRow) =>
    [clientContactName(client), client.address].filter(Boolean).join(", ");

  // One menu for the table row and the phone card.
  const rowMenu = (client: ClientRow) => (
    <RowActionsMenu label={`Actions for ${clientDisplayName(client)}`}>
      <ContactMenuItems phone={client.phone} email={client.email} />
      <MenuSection label="Next step" />
      <div className="py-1 text-left">
        <MenuActionLink href={`/clients/${shortId(client.id)}`} icon="open">Open</MenuActionLink>
        {hasJobs && canFollow("/jobs/new", user) ? (
          <MenuActionLink href={`/jobs/new?clientId=${client.id}`} icon="job" tone="accent">New repair job</MenuActionLink>
        ) : null}
        {hasJobs && client._count.jobs > 0 ? (
          <MenuActionLink href={`/jobs?client=${client.id}`} icon="job">See jobs</MenuActionLink>
        ) : null}
        {hasSales && can.createQuotations(user) ? (
          <MenuActionLink href={`/sales/quotations/new?clientId=${client.id}`} icon="quote">New quotation</MenuActionLink>
        ) : null}
        {user.role === "ADMIN" && client._count.jobs === 0 ? (
          <form action={deleteClientAction} className="mt-1 border-t border-[var(--line)] px-1 pt-1">
            <input type="hidden" name="id" value={client.id} />
            <ConfirmSubmitButton
              message={`Delete ${clientDisplayName(client)}? This cannot be undone.`}
              confirmLabel="Delete client"
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-[var(--panel-strong)] dark:text-red-400"
            >
              Delete client
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </div>
    </RowActionsMenu>
  );

  return (
    <DisclosureProvider defaultOpen={Boolean(filters.createError)}>
    <section className="space-y-4">

      {filters.error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-600 dark:text-red-400"
        >
          {filters.error}
        </p>
      ) : null}

      <StatCards
        columns={hasJobs ? 4 : 3}
        cards={[
          { key: "total",  label: "Clients",             value: kpiTotal,          muted: kpiTotal === 0 },
          { key: "new",    label: "New this month",      value: kpiNewThisMonth,   tone: "good" as const,   muted: kpiNewThisMonth === 0 },
          { key: "active", label: "With a repair open",  value: kpiWithActiveJobs, tone: "accent" as const, muted: kpiWithActiveJobs === 0 },
          { key: "orgs",   label: "Businesses",          value: kpiWithOrg,        sub: "clients with a business name", muted: kpiWithOrg === 0 },
        ].filter((card) => hasJobs || card.key !== "active")}
      />

      <DocListToolbar
        action="/clients"
        q={filters.q ?? ""}
        hidden={{
          segment: filters.segment ?? "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
        }}
        clearHref={clearSearchHref}
        label="Search clients"
        placeholder="Search name, phone, email or address"
        phonePlaceholder="Search clients"
        navLabel="Filter clients"
        tabs={[
          { key: "all",    label: "All",             count: totalClients },
          { key: "active", label: "With jobs",       count: activeClients },
          { key: "new",    label: "No job yet",      count: newClients },
          // No bubble: the count of clients with 3 or more jobs is not queried.
          { key: "high",   label: "3 or more jobs",  count: undefined },
        ].filter(({ key }) => hasJobs || key === "all").map((t) => ({
          ...t,
          href: segmentHref(t.key),
          active: segment === t.key,
        }))}
        extra={
          <a
            href={`/api/lists/export?${new URLSearchParams({ type: "clients", ...(filters.q ? { q: filters.q } : {}), ...(segment !== "all" ? { segment } : {}) }).toString()}`}
            className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="Download the clients in this list as a spreadsheet file"
          >
            Export
          </a>
        }
        primary={canAdd ? (
          <DisclosureTrigger
            className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
            label="New client"
            openLabel="Close"
          />
        ) : undefined}
        phonePrimary={canAdd ? (
          <DisclosureTrigger
            className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
            label="New client"
            openLabel="Close"
          />
        ) : undefined}
      />

      {/* The new-client form, opened by the "New client" button above. */}
      {canAdd ? (
        <DisclosurePanel>
          <form action={createClientAction} className={cardClass}>
            <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">New client</p>
            <div className="space-y-3 p-4">
              {filters.createError ? (
                <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-600 dark:text-red-400">
                  {filters.createError}
                </p>
              ) : null}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/*
                  These mirror createClientSchema (min 2, min 3, a real email)
                  so the browser refuses exactly what the server would refuse, and
                  says which field, at the field. The server action still validates
                  independently; it is its own entry point and this is not the
                  check, only the fast half of it.
                */}
                <label className="block">
                  <span className={labelClass}>Full name <span className="text-red-600 dark:text-red-400">*</span></span>
                  <input name="fullName" required minLength={2} className={boxClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Phone number <span className="text-red-600 dark:text-red-400">*</span></span>
                  <input name="phone" required minLength={3} className={boxClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Email address</span>
                  <input name="email" type="email" className={boxClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Business name, if they are a business</span>
                  <input name="organization" className={boxClass} />
                </label>
              </div>
              <details>
                <summary className="cursor-pointer text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">More: address and account number</summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={labelClass}>Address or location</span>
                    <input name="address" className={boxClass} />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Account number</span>
                    <input name="accountNumber" className={boxClass} />
                  </label>
                </div>
              </details>
              <div className="flex items-center gap-3">
                <SubmitButton bare className="btn-premium rounded-lg px-4 py-2.5 text-[0.8125rem] font-bold">
                  Save client
                </SubmitButton>
                <DisclosureClose className="text-[0.8125rem] font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">
                  Cancel
                </DisclosureClose>
              </div>
            </div>
          </form>
        </DisclosurePanel>
      ) : null}

      <DataTable stickyHeader
        rows={clients as ClientRow[]}
        getRowKey={(client) => client.id}
        empty={
          hasClientFilters ? (
            <>No clients match. <Link href="/clients" className="text-[var(--accent)] hover:underline">Show all clients</Link></>
          ) : (
            <>
              No clients yet. Add your first client to start taking jobs and sales.{" "}
              {canAdd ? (
                <DisclosureTrigger className="font-semibold text-[var(--accent)] hover:underline" label="Add a client" openLabel="Close form" />
              ) : null}
            </>
          )
        }
        renderMobileCard={(client) => (
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/clients/${shortId(client.id)}`} className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                  {clientDisplayName(client)}
                </Link>
                {client._count.jobs > 0 ? (
                  <span className="shrink-0 text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{jobsLabel(client._count.jobs)}</span>
                ) : null}
              </div>
              {/* The organisation is the name above, so this line carries the
                  contact instead of repeating it. */}
              {contactLine(client) ? (
                <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{contactLine(client)}</p>
              ) : null}
              <div className="mt-1">
                <PhoneLinks phone={client.phone} />
              </div>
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
                {contactLine(client) ? (
                  <p className="max-w-[22rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={contactLine(client)}>{contactLine(client)}</p>
                ) : null}
              </div>
            ),
          },
          {
            key: "phone",
            header: "Phone",
            className: "whitespace-nowrap",
            cell: (client) => <PhoneLinks phone={client.phone} />,
          },
          {
            key: "email",
            header: "Email",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
            cell: (client) => client.email ?? <span className="opacity-30">—</span>,
          },
          ...(hasJobs ? [{
            key: "jobs",
            header: "Jobs",
            align: "right" as const,
            className: "whitespace-nowrap tabular-nums",
            cell: (client: ClientRow) =>
              client._count.jobs > 0 ? (
                <Link href={`/jobs?client=${client.id}`} className="text-[0.8125rem] tabular-nums text-[var(--ink)] hover:underline">
                  {jobsLabel(client._count.jobs)}
                </Link>
              ) : (
                <span className="text-[0.75rem] text-[var(--ink-muted)]/40">—</span>
              ),
          }] : []),
          {
            key: "joined",
            header: "Client since",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
            cell: (client) => plainDate(client.createdAt),
          },
        ]}
        actions={(client) => rowMenu(client)}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="clients"
        hrefForPage={clientsHref}
        pageSize={pageSize}
        hrefForSize={clientsSizeHref}
      />

      <NameTidySection changes={nameTidies} action={tidyClientNamesAction} noun="clients" secondLine="No company" />

    </section>
    </DisclosureProvider>
  );
}
