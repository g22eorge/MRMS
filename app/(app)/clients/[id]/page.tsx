// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { loadScreenWords } from "@/lib/trades/screen-words";
import { currentStage } from "@/lib/trades/stage-moves";
import { tidyClientNames } from "@/lib/names/tidy";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { SearchToggle } from "@/components/shared/SearchToggle";
import { JobStatusBadge } from "@/components/jobs/JobStatusBadge";
import { DataTable } from "@/components/ui/DataTable";
import { UI_JOB_STATUSES, JobStatus, FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { can } from "@/lib/permissions";
import { prisma, type Row } from "@/lib/prisma";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { formatMoney } from "@/lib/currency";
import { getClientStatement } from "@/lib/commercial/statements";
import { shareStatementDocument } from "@/lib/notifications/share-document";
import { flash, flashError } from "@/lib/flash";
import { createPortalUserAction, togglePortalUserAction, deletePortalUserAction, resetPortalUserPasswordAction, linkPortalUserToClientAction, unlinkPortalUserFromClientAction } from "./portal-actions";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { MergeClientPanel } from "@/components/clients/MergeClientPanel";
import { ClientProfileCard } from "@/components/clients/ClientProfileCard";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { getOrgModules } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { KEPT_ON, keptOnDate } from "@/lib/trades/intake";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { prefillKeptAnswers } from "@/lib/trades/intake";
import { branchLimit, branchWhere } from "@/lib/branches/scope";
import { clientDisplayName } from "@/lib/client-name";
import { assertOrgCanMutate } from "@/lib/org-write";
import { formatEATDocDate, formatEATDateTime } from "@/lib/date-eat";

// "6 Dec 2026", not 06/12/2026.
const plainDate = (value: Date | string) => formatEATDocDate(new Date(value));
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type SummaryRow } from "@/components/record/RecordSummaryRail";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { icontains } from "@/lib/db/search";
import { enumLabel } from "@/lib/labels";
import { RecordAddress } from "@/components/routing/RecordAddress";
import { recordId } from "@/lib/routing/record-ref";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
import { buttonClasses } from "@/components/ui/Button";
import { MenuActionLink, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { readFailed } from "@/lib/read-failed";
import { staffStatusWords } from "@/lib/trades/status-words";
const updateClientSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the client's name"),
  phone: z.string().min(4, "Enter a valid phone number"),
  // The create form validates this; without the same check here an address
  // could be captured correctly and then edited into something undeliverable.
  email: z.string().email("Enter a valid email address, or leave it blank").optional().or(z.literal("")),
  organization: z.string().optional(),
  address: z.string().optional(),
  accountNumber: z.string().optional(),
  notes: z.string().optional(),
});

export type UpdateClientState = { ok: boolean; error: string | null };

const addNoteSchema = z.object({
  body: z.string().min(2),
});


export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; q?: string; error?: string; edit?: string; merge?: string }>;
}) {
  const { id: ref } = await params;
  const filters = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  const statusOptionLabel = staffStatusWords(org.tradeKey);
  const sw = await loadScreenWords(orgId);
  // A trade's job shows its own stage on its badge, not repair's status.
  const tradeStages = sw.staged ? (await loadOrgTrade(orgId)).stages : null;
  const stageOf = (job: { status: JobStatus; stageKey?: string | null }) =>
    tradeStages && job.status !== "CLOSED" ? currentStage(tradeStages, { status: job.status, stageKey: job.stageKey ?? null })?.label : undefined;
  const id = await recordId("client", ref, orgId);
  const hasJobs = (await getOrgModules(orgId)).has("JOBS");
  const canEdit = user.role === "ADMIN" || user.role === "OPS";
  const canSeeFinancials = can.viewFinancials(user) && can.viewTotals(user);

  if (!can.viewClientInfo(user)) {
    redirect("/dashboard");
  }

  let notesFeatureAvailable = true;
  let clientData: Awaited<ReturnType<typeof prisma.client.findUnique>>;

  try {
    clientData = await prisma.client.findUnique({
      where: { id, orgId },
      include: {
        jobs: {
          where: {
            // The client is shared; their jobs are not (ADR-012).
            ...branchWhere(user),
            ...(filters.status ? { status: filters.status as JobStatus } : {}),
            ...(filters.q
              ? {
                  OR: [
                    { jobNumber: icontains(filters.q) },
                    { brand: icontains(filters.q) },
                    { model: icontains(filters.q) },
                  ],
                }
              : {}),
          },
          orderBy: { receivedAt: "desc" },
          take: 25,
        },
        notesEntries: {
          include: { author: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
  } catch {
    notesFeatureAvailable = false;
    clientData = await prisma.client.findUnique({
      where: { id, orgId },
      include: {
        jobs: {
          where: {
            // The client is shared; their jobs are not (ADR-012).
            ...branchWhere(user),
            ...(filters.status ? { status: filters.status as JobStatus } : {}),
            ...(filters.q
              ? {
                  OR: [
                    { jobNumber: icontains(filters.q) },
                    { brand: icontains(filters.q) },
                    { model: icontains(filters.q) },
                  ],
                }
              : {}),
          },
          orderBy: { receivedAt: "desc" },
          take: 25,
        },
      },
    });
  }

  if (!clientData) {
    {
      notFound();
    }
  }

  type ClientDetail = Row<typeof prisma.client, {
    include: {
      jobs: true;
      notesEntries: { include: { author: { select: { name: true } } } };
    };
  }>;

  const client = {
    ...(clientData as ClientDetail),
    notesEntries: notesFeatureAvailable ? (clientData as ClientDetail).notesEntries : [],
  } as ClientDetail;

  // M20: statement of account (receivables) — only for finance-capable roles.
  const statement = canSeeFinancials ? await getClientStatement(orgId, id, org.baseCurrency, branchLimit(user)) : null;

  // Portal access (Phase 4): corporate-client logins this shop has provisioned.
  const portalUsers = canEdit
    ? await prisma.portalUser.findMany({
        where: { orgId, clientId: id },
        select: {
          id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true,
          linkedClients: { select: { client: { select: { id: true, fullName: true, organization: true } } } },
        },
        orderBy: { createdAt: "asc" },
      }).catch(readFailed("(app)/clients/[id]/page.tsx", []))
    : [];

  // De-duplication: ADMINs can merge this client into another (moves every
  // linked record, then removes this one). Candidates = the org's other clients.
  const isAdmin = user.role === "ADMIN";
  const recordHref = `/clients/${shortId(id)}`;

  // The trade's details kept on the client (lib/trades): measurements, a vehicle.
  // The org's own trade, so a custom trade's own questions count too.
  const keptTemplate = (await loadOrgTrade(orgId)).template;
  const keptFields = (keptTemplate.intakeFields ?? []).filter((f) => f.keepOnClient);
  const keptTitle = tradeWorkspace(org.tradeKey)?.keptTitle ?? "Details kept for the next job";
  const keptAnswers = prefillKeptAnswers(keptFields, {}, (clientData as { tradeDetails?: unknown }).tradeDetails);
  const keptOn = keptOnDate((clientData as { tradeDetails?: unknown }).tradeDetails);
  const canEditKept = can.createJob(user);

  async function saveKeptDetails(formData: FormData) {
    "use server";
    const { user: currentUser, orgId: keptOrgId, org: keptOrg } = await requireOrgSession();
    assertOrgCanMutate({ access: keptOrg.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
    if (!can.createJob(currentUser)) return;
    const template = (await loadOrgTrade(keptOrgId)).template;
    const fields = (template.intakeFields ?? []).filter((f) => f.keepOnClient);
    const answers: Record<string, string> = {};
    for (const f of fields) {
      const v = String(formData.get(`kept_${f.key}`) ?? "").trim().slice(0, 500);
      if (v) answers[f.key] = v;
    }
    // Dated, so staff can tell old measurements from new ones.
    await prisma.client.updateMany({ where: { id, orgId: keptOrgId }, data: { tradeDetails: { ...answers, [KEPT_ON]: new Date().toISOString().slice(0, 10) } } });
    revalidatePath(`/clients/${shortId(id)}`);
  }
  const editing = canEdit && filters.edit === "1";
  const mergeCandidates = isAdmin
    ? await prisma.client.findMany({
        where: { orgId, id: { not: id } },
        select: { id: true, fullName: true, phone: true, organization: true },
        orderBy: [{ organization: "asc" }, { fullName: "asc" }],
        take: 500,
      }).catch(readFailed("(app)/clients/[id]/page.tsx", []))
    : [];
  const canMerge = isAdmin && mergeCandidates.length > 0;
  const merging = canMerge && filters.merge === "1";

  async function updateClient(_prev: UpdateClientState, formData: FormData): Promise<UpdateClientState> {
    "use server";
    const { user: currentUser, orgId: updateOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
    if (!(currentUser.role === "ADMIN" || currentUser.role === "OPS")) {
      return { ok: false, error: "You do not have permission to edit clients." };
    }

    const parsed = updateClientSchema.safeParse({
      fullName: String(formData.get("fullName") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      email: String(formData.get("email") ?? ""),
      organization: String(formData.get("organization") ?? ""),
      address: String(formData.get("address") ?? ""),
      accountNumber: String(formData.get("accountNumber") ?? ""),
      notes: String(formData.get("notes") ?? ""),
    });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the details and try again." };
    }

    // Prices and credit are an administrator's to give (ADR-015).
    const typedLimit = String(formData.get("creditLimit") ?? "").replace(/[,\s]/g, "");
    const creditLimit = typedLimit === "" ? null : Number(typedLimit);
    if (creditLimit !== null && !(Number.isFinite(creditLimit) && creditLimit >= 0)) return { ok: false, error: "Enter the credit limit as an amount, or leave it blank for no limit." };
    const terms = currentUser.role === "ADMIN" && formData.has("termsShown") ? { wholesale: formData.get("wholesale") === "1", creditLimit } : null;
    const before = terms ? await prisma.client.findFirst({ where: { id, orgId: updateOrgId }, select: { wholesale: true, creditLimit: true } }) : null;

    try {
      const names = tidyClientNames({
        fullName: sanitizeText(parsed.data.fullName),
        organization: sanitizeOptionalText(parsed.data.organization),
      });
      await prisma.client.update({
        where: { id, orgId: updateOrgId },
        data: {
          fullName: names.fullName,
          phone: sanitizeText(parsed.data.phone),
          email: sanitizeOptionalText(parsed.data.email),
          organization: names.organization,
          address: sanitizeOptionalText(parsed.data.address),
          accountNumber: sanitizeOptionalText(parsed.data.accountNumber),
          ...terms,
        },
      });
      if (terms && before && (before.wholesale !== terms.wholesale || before.creditLimit !== terms.creditLimit)) {
        await writeSystemAuditEvent({
          orgId: updateOrgId, actorUserId: currentUser.id, entityType: "Client", entityId: id, action: "CLIENT_TERMS_CHANGED",
          summary: `${names.organization || names.fullName}: ${terms.wholesale ? "wholesale prices" : "retail prices"}, ${terms.creditLimit == null ? "no credit limit" : `credit limit ${formatMoney(terms.creditLimit, org.baseCurrency)}`}`,
        });
      }
    } catch (err) {
      // phone is unique per org (phone_orgId) — surface a friendly conflict.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        return { ok: false, error: "Another client in your organisation already uses that phone number." };
      }
      throw err;
    }

    revalidatePath(`/clients/${id}`);
    redirect(flash(`/clients/${shortId(id)}`, "Client saved"));
  }

  async function sendStatementAction(formData: FormData) {
    "use server";
    const { user: currentUser, orgId: sendOrgId, org: sendOrg } = await requireOrgSession();
    // Chasing what you are owed stays available on a suspended workspace, same
    // rule as capturing a payment or sending an invoice.
    assertOrgCanMutate({ access: sendOrg.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "PAYMENT" });
    if (!can.viewFinancials(currentUser)) {
      redirect(flashError(`/clients/${shortId(id)}`, "You do not have permission to send statements."));
    }

    const channel = String(formData.get("channel") ?? "") === "email" ? "email" : "whatsapp";
    const sent = await shareStatementDocument({ orgId: sendOrgId, clientId: id, channel, baseCurrency: sendOrg.baseCurrency });
    revalidatePath(`/clients/${id}`);
    const via = channel === "email" ? "email" : "WhatsApp";
    redirect(sent
      ? flash(`/clients/${shortId(id)}`, `Statement sent by ${via}`)
      : flashError(`/clients/${shortId(id)}`, `Statement could not be sent by ${via}. Check the client's ${channel === "email" ? "email address" : "phone number"} and the message outbox.`));
  }

  async function addClientNote(formData: FormData) {
    "use server";
    const { session, user: currentUser, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
    if (!(currentUser.role === "ADMIN" || currentUser.role === "OPS")) {
      return;
    }

    const parsed = addNoteSchema.safeParse({
      body: String(formData.get("body") ?? ""),
    });
    if (!parsed.success) return;

    if (!notesFeatureAvailable) return;

    await prisma.clientNote.create({
      data: {
        clientId: id,
        authorId: session.user.id,
        body: sanitizeText(parsed.data.body),
      },
    });
    revalidatePath(`/clients/${id}`);
  }

  const DONE_STATUSES = [...FINISHED_JOB_STATUSES];

  // Counted across every job of this client, not from `client.jobs` — that list
  // is capped at 25 and honours the page's status/search filters, so deriving
  // the summary from it understated a busy client and moved as you filtered.
  const [totalJobs, completedJobs] = await Promise.all([
    prisma.job.count({ where: { orgId, ...branchWhere(user), clientId: id } }),
    prisma.job.count({ where: { orgId, ...branchWhere(user), clientId: id, status: { in: DONE_STATUSES as JobStatus[] } } }),
  ]);
  const openJobs = totalJobs - completedJobs;
  const completionRate = totalJobs > 0 ? (completedJobs / totalJobs) * 100 : 0;

  // Work delivered but never billed. The statement only counts invoices and POS
  // sales, so a client whose finished jobs were never invoiced reads as
  // "Billed 0 / Outstanding 0" however much work was done for them. This
  // surfaces that gap without creating any document.
  //
  // Aggregated over every job of this client, not `client.jobs` — that list is
  // capped at 25 and honours the page's status/search filters, so a money total
  // derived from it would change as the user filters.
  // `clientBill` is the client-facing amount (DB column finalCost).
  const uninvoicedWork = canSeeFinancials
    ? (
        await prisma.job.aggregate({
          where: {
            orgId,
            ...branchWhere(user),
            clientId: id,
            status: { in: DONE_STATUSES as JobStatus[] },
            invoice: { is: null },
          },
          _sum: { clientBill: true },
        })
      )._sum.clientBill ?? 0
    : 0;

  // Likewise filter-independent: the most recent job touch for this client,
  // falling back to the client record itself when they have no jobs.
  const lastTouchedJob = await prisma.job.findFirst({
    where: { orgId, ...branchWhere(user), clientId: id },
    orderBy: { updatedAt: "desc" },
    select: { updatedAt: true },
  });
  const latestActivity = lastTouchedJob?.updatedAt ?? client.updatedAt;
  const hasHistoryFilters = Boolean(filters.q || filters.status);
  // Only worth a banner when the job list is filtered; otherwise the page speaks
  // for itself — no filler "client workspace" prose.
  const clientBrief = hasHistoryFilters
    ? `Showing filtered jobs. Clear the filters to see all of this client's ${sw.works}.`
    : null;

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const quietButton =
    "rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const boxClass =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
  const tabClass = (active: boolean) =>
    `relative inline-flex items-center whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
    }`;
  type JobRow = ClientDetail["jobs"][number];
  const deviceName = (job: JobRow) => shownDeviceName(job.brand, job.model) || sw.Item;
  const jobHref = (job: JobRow) => `/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=/clients/${client.id}&returnLabel=Client`;
  const accountName = (c: { organization: string | null; fullName: string }) =>
    c.organization ? `${c.organization}, ${c.fullName}` : c.fullName;

  return (
    <div className="space-y-4">
      <RecordAddress kind="client" id={id} orgId={orgId} />
      <FormErrorBanner message={filters.error} />
      {clientBrief ? (
        <p className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{clientBrief}</p>
      ) : null}
      <RecordActionBar
        backHref="/clients"
        // The organisation is the account; the contact shows in the side panel.
        title={clientDisplayName(client)}
        primary={canEdit && hasJobs ? (
          <Link href={`/jobs/new?clientId=${client.id}`} className={buttonClasses("primary", "sm")}>{sw.staged ? "New job" : "New repair"}</Link>
        ) : undefined}
        secondary={canEdit && !editing ? (
          <Link href={`${recordHref}?edit=1`} className={buttonClasses("secondary", "sm")}>Edit</Link>
        ) : undefined}
        overflow={canMerge ? (
          <RowActionsMenu label={`Actions for ${clientDisplayName(client)}`}>
            <MenuActionLink href={`${recordHref}?merge=1`} icon="person">Merge into another client</MenuActionLink>
          </RowActionsMenu>
        ) : undefined}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">

      {editing ? (
        <ClientProfileCard
          client={{
            fullName: client.fullName,
            phone: client.phone,
            email: client.email,
            organization: client.organization,
            address: client.address,
            accountNumber: client.accountNumber,
          }}
          terms={isAdmin ? { wholesale: client.wholesale, creditLimit: client.creditLimit, currency: org.baseCurrency } : null}
          cancelHref={recordHref}
          action={updateClient}
        />
      ) : null}

      {merging ? (
        <MergeClientPanel sourceId={client.id} sourceName={clientDisplayName(client)} sourceEmail={client.email} candidates={mergeCandidates} cancelHref={recordHref} />
      ) : null}

      {/* Details kept for the next job (a tailor's measurements, a garage's
          vehicle): filled into the next intake and printed on the job card. */}
      {keptFields.length > 0 ? (
        <form action={saveKeptDetails} className={cardClass}>
          <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
            {keptTitle}
            {keptOn ? <span className="ml-2 font-normal text-[var(--ink-muted)]">taken on {formatEATDocDate(new Date(`${keptOn}T12:00:00Z`))}</span> : null}
          </p>
          <div className="grid gap-2 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
            {keptFields.map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">{f.label}</span>
                <input
                  name={`kept_${f.key}`}
                  defaultValue={keptAnswers[f.key] ?? ""}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  readOnly={!canEditKept}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]"
                />
              </label>
            ))}
          </div>
          {canEditKept ? (
            <div className="flex justify-end px-4 pb-3">
              <SubmitButton variant="secondary">Save {keptTitle.toLowerCase()}</SubmitButton>
            </div>
          ) : null}
        </form>
      ) : null}

      {/* Repair history. Left out for a business without the repair module. */}
      {hasJobs ? (
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2.5">
          <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">{org.tradeKey !== "repair" ? "Jobs" : "Repairs"}</p>
          <SearchToggle
            basePath={`/clients/${shortId(id)}`}
            defaultValue={filters.q}
            placeholder={`Search job number or ${sw.item}`}
            preserve={{ status: filters.status }}
          />
        </div>
        <nav aria-label={`Filter ${sw.works} by status`} className="mt-1 flex items-center gap-x-0.5 overflow-x-auto border-b border-[var(--line)] px-2">
          <Link href={`/clients/${shortId(id)}`} className={tabClass(!filters.status)} aria-current={!filters.status ? "page" : undefined}>
            All
          </Link>
          {UI_JOB_STATUSES.map((status) => (
            <Link
              key={status}
              href={`/clients/${shortId(id)}?${new URLSearchParams({ ...(filters.q ? { q: filters.q } : {}), status }).toString()}`}
              className={tabClass(filters.status === status)}
              aria-current={filters.status === status ? "page" : undefined}
            >
              {statusOptionLabel[status]}
            </Link>
          ))}
        </nav>

        <DataTable
          frameless
          rows={client.jobs as JobRow[]}
          getRowKey={(job) => job.id}
          empty={hasHistoryFilters ? "No jobs match this filter." : `No ${sw.works} for this client yet.`}
          columns={[
            {
              key: "job",
              header: "Job",
              className: "whitespace-nowrap",
              cell: (job) => (
                <Link href={jobHref(job)} className="mono font-semibold text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
              ),
            },
            {
              key: "device",
              header: sw.Item,
              className: "font-medium text-[var(--ink)]",
              cell: (job) => deviceName(job),
            },
            {
              key: "status",
              header: "Status",
              cell: (job) => <JobStatusBadge status={job.status} label={stageOf(job)} />,
            },
            {
              key: "received",
              header: "Brought in",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (job) => plainDate(job.receivedAt),
            },
          ]}
          renderMobileCard={(job) => (
            <div className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <Link href={jobHref(job)} className="mono min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)]">{docNo(job.jobNumber)}</Link>
                <span className="shrink-0"><JobStatusBadge status={job.status} label={stageOf(job)} /></span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                <p className="min-w-0 [overflow-wrap:anywhere]">{deviceName(job)}</p>
                <p className="shrink-0">{plainDate(job.receivedAt)}</p>
              </div>
            </div>
          )}
        />
      </div>
      ) : null}

      {statement ? (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Statement of account</p>
            <div className="flex flex-wrap items-center gap-2">
              {/* Same document the customer downloads from the portal. */}
              {can.exportData(user) ? (
                <a href={`/api/clients/${id}/statement?download=1`} className={quietButton}>
                  Download PDF
                </a>
              ) : null}
              {/* Sends a portal link, not an /api PDF path: those need a staff
                  session, so a customer clicking one only reaches a login page. */}
              {client.phone ? (
                <form action={sendStatementAction}>
                  <input type="hidden" name="channel" value="whatsapp" />
                  <button className={quietButton}>
                    Send by WhatsApp
                  </button>
                </form>
              ) : null}
              {client.email ? (
                <form action={sendStatementAction}>
                  <input type="hidden" name="channel" value="email" />
                  <button className={quietButton}>
                    Send by email
                  </button>
                </form>
              ) : null}
            </div>
          </div>
          {/* A side column on a laptop: cards until the window is wide enough
              for the whole table beside the summary. */}
          <DataTable
            frameless
            cardsUntil="2xl"
            rows={statement.lines}
            getRowKey={(l) => `${l.type}-${l.number}`}
            empty="Nothing has been billed to this client yet."
            columns={[
              {
                key: "document",
                header: "Document",
                cell: (l) => (
                  <>
                    <p className="whitespace-nowrap">
                      <span className="text-[var(--ink-muted)]">{l.type}</span>{" "}
                      <span className="mono font-semibold text-[var(--ink)]">{l.number}</span>
                    </p>
                    {/* Beside the summary a laptop has no room for a date column. */}
                    <p className="text-[0.75rem] text-[var(--ink-muted)] 2xl:hidden">{plainDate(l.date)}</p>
                  </>
                ),
              },
              {
                key: "date",
                header: "Date",
                headerClassName: "hidden 2xl:table-cell",
                className: "hidden whitespace-nowrap text-[var(--ink-muted)] 2xl:table-cell",
                cell: (l) => plainDate(l.date),
              },
              {
                key: "billed",
                header: "Billed",
                align: "right" as const,
                className: "whitespace-nowrap tabular-nums",
                cell: (l) => formatMoney(l.billed, statement.currency),
              },
              ...(statement.totals.credited ? [{
                key: "credited",
                header: "Credited",
                align: "right" as const,
                headerClassName: "hidden 2xl:table-cell",
                className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] 2xl:table-cell",
                cell: (l: (typeof statement.lines)[number]) => (l.credited ? formatMoney(l.credited, statement.currency) : "—"),
              }] : []),
              {
                key: "paid",
                header: "Paid",
                align: "right" as const,
                className: "whitespace-nowrap tabular-nums text-emerald-600 dark:text-emerald-400",
                cell: (l) => (l.paid ? formatMoney(l.paid, statement.currency) : "—"),
              },
              {
                key: "balance",
                header: "Still owed",
                align: "right" as const,
                className: "whitespace-nowrap tabular-nums",
                cell: (l) => (
                  <span className={l.balance > 0 ? "text-red-600 dark:text-red-400" : "text-[var(--ink-muted)]"}>{formatMoney(l.balance, statement.currency)}</span>
                ),
              },
              {
                key: "running",
                header: "Running balance",
                align: "right" as const,
                className: "whitespace-nowrap font-semibold tabular-nums",
                cell: (l) => formatMoney(l.running, statement.currency),
              },
            ]}
            renderMobileCard={(l) => (
              <div className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-[0.9375rem] [overflow-wrap:anywhere]">
                    <span className="text-[var(--ink-muted)]">{l.type}</span>{" "}
                    <span className="mono font-semibold text-[var(--ink)]">{l.number}</span>
                  </p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoney(l.billed, statement.currency)}</p>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                  <p className="min-w-0">
                    {plainDate(l.date)}, paid {formatMoney(l.paid, statement.currency)}
                    {l.credited ? `, credited ${formatMoney(l.credited, statement.currency)}` : ""}
                  </p>
                  <p className={`shrink-0 tabular-nums ${l.balance > 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                    Still owed {formatMoney(l.balance, statement.currency)}
                  </p>
                </div>
                <p className="mt-0.5 text-right text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                  Running balance <span className="font-semibold text-[var(--ink)]">{formatMoney(l.running, statement.currency)}</span>
                </p>
              </div>
            )}
          />
          {/* What is owed, by how long overdue: the aged receivables bands. */}
          {statement.ageing.total > 0 ? (
            <div className="border-t border-[var(--line)] px-4 py-3">
              <p className="text-[0.75rem] text-[var(--ink-muted)]">Still owed, by how long overdue</p>
              <dl className={`mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 ${statement.ageing.credit > 0 ? "" : "2xl:grid-cols-5"}`}>
                {statement.ageing.bands.map((band) => (
                  <div key={band.key} className="min-w-0">
                    <dt className="text-[0.6875rem] text-[var(--ink-muted)]">{band.label}</dt>
                    <dd className={`text-[0.8125rem] font-semibold tabular-nums ${band.amount ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                      {band.amount ? formatMoney(band.amount, statement.currency) : "—"}
                    </dd>
                  </div>
                ))}
                {/* Credit on other documents: the row then ends on the balance due. */}
                {statement.ageing.credit > 0 ? (
                  <div className="min-w-0">
                    <dt className="text-[0.6875rem] text-[var(--ink-muted)]">Less credit held</dt>
                    <dd className="text-[0.8125rem] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      -{formatMoney(statement.ageing.credit, statement.currency)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className={cardClass}>
        <p className={cardHead}>Notes for staff</p>
        <form action={addClientNote} className="flex flex-col gap-2 p-4">
          <label className="block">
            <span className={labelClass}>New note (only staff see it)</span>
            <textarea name="body" required className="min-h-24 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/20" />
          </label>
          <SubmitButton bare disabled={!notesFeatureAvailable} className="btn-premium-secondary self-start rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold disabled:opacity-60">Add note</SubmitButton>
        </form>

        <div className="space-y-2 px-4 pb-4">
          {!notesFeatureAvailable ? (
            <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">Notes could not be loaded just now. Try again in a moment; if it keeps happening, tell your administrator.</p>
          ) : null}

          {client.notes?.trim() ? (
            <div className="border-b border-[var(--line)] pb-2">
              <p className="whitespace-pre-line text-[0.8125rem] leading-relaxed text-[var(--ink)]/90 [overflow-wrap:anywhere]">{client.notes}</p>
              <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">Earlier note</p>
            </div>
          ) : null}
          {client.notesEntries.length === 0 ? (
            client.notes?.trim() ? null : <p className="text-[0.75rem] text-[var(--ink-muted)]">No notes yet.</p>
          ) : (
            client.notesEntries.map((note: ClientDetail["notesEntries"][number]) => (
              <div key={note.id} className="border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0">
                <p className="text-[0.8125rem] leading-relaxed text-[var(--ink)]/90 [overflow-wrap:anywhere]">{note.body}</p>
                <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">
                  {note.author.name}, {formatEATDateTime(note.createdAt)}
                </p>
              </div>
            ))
          )}
        </div>
      </div>

      {canEdit ? (
        <div className={cardClass}>
          <p className={cardHead}>Client portal logins</p>
          <div className="p-4">

          {portalUsers.length > 0 && (
            <div className="mb-3 space-y-2">
              {portalUsers.map((pu) => (
                <div key={pu.id} className="rounded-xl border border-[var(--line)] bg-[var(--panel-strong)]/40 px-3 py-2 text-[0.8125rem]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--ink)]">
                        {pu.name}
                        {!pu.isActive && <span className="ml-1.5 rounded bg-red-500/10 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-red-600 dark:text-red-400">Access removed</span>}
                      </p>
                      <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{pu.email}, {enumLabel(pu.role)}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <form action={togglePortalUserAction}>
                        <input type="hidden" name="portalUserId" value={pu.id} />
                        <input type="hidden" name="clientId" value={client.id} />
                        <SubmitButton bare className="rounded-lg border border-[var(--line)] px-2.5 py-1 text-[0.75rem] font-semibold hover:bg-[var(--panel-strong)]">
                          {pu.isActive ? "Remove access" : "Give access back"}
                        </SubmitButton>
                      </form>
                      {/* Removing access keeps the login so it can be given back;
                          deleting removes it for good, for one created in error. */}
                      <form action={deletePortalUserAction}>
                        <input type="hidden" name="portalUserId" value={pu.id} />
                        <input type="hidden" name="clientId" value={client.id} />
                        <ConfirmSubmitButton
                          message={`Delete the portal login for ${pu.email}? They lose access immediately and it cannot be restored. The client's repairs and documents are not affected.`}
                          confirmLabel="Delete login"
                          className="rounded-lg border border-red-500/30 px-2.5 py-1 text-[0.75rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
                        >
                          Delete
                        </ConfirmSubmitButton>
                      </form>
                    </div>
                  </div>
                  {/* For a customer who has forgotten their password. Closed by
                      default so a password field is never sitting open on the
                      page next to every login. */}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">Reset password</summary>
                    <form action={resetPortalUserPasswordAction} className="mt-1.5 flex flex-wrap items-end gap-1.5">
                      <input type="hidden" name="portalUserId" value={pu.id} />
                      <input type="hidden" name="clientId" value={client.id} />
                      <label className="block min-w-0 flex-1">
                        <span className={labelClass}>New temporary password, at least 8 characters</span>
                        <input
                          name="password"
                          type="text"
                          required
                          minLength={8}
                          autoComplete="off"
                          aria-label={`New temporary password for ${pu.email}`}
                          className="w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-1 text-[0.75rem] outline-none focus:border-[var(--accent)]/50"
                        />
                      </label>
                      <SubmitButton bare className="whitespace-nowrap rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-1 text-[0.75rem] font-semibold text-[var(--accent)]">
                        Set new password
                      </SubmitButton>
                    </form>
                    <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">
                      Signs them out everywhere. Give them this password; they will be asked to choose their own when they sign in.
                    </p>
                  </details>
                  {/* Multi-account: this login also manages these client accounts. */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Also manages</span>
                    {pu.linkedClients.length === 0 ? (
                      <span className="text-[0.75rem] text-[var(--ink-muted)]">this account only</span>
                    ) : (
                      pu.linkedClients.map((l) => (
                        <form key={l.client.id} action={unlinkPortalUserFromClientAction} className="inline-flex">
                          <input type="hidden" name="portalUserId" value={pu.id} />
                          <input type="hidden" name="clientId" value={l.client.id} />
                          <input type="hidden" name="fromClientId" value={client.id} />
                          <SubmitButton bare title="Remove this account" className="inline-flex items-center gap-1 rounded-full bg-[var(--panel)] px-2 py-0.5 text-[0.71875rem] font-semibold text-[var(--ink)] hover:bg-red-500/10">
                            {accountName(l.client)} <span className="text-red-600 dark:text-red-400">×</span>
                          </SubmitButton>
                        </form>
                      ))
                    )}
                    {mergeCandidates.length > 0 ? (
                      <form action={linkPortalUserToClientAction} className="flex w-full min-w-0 items-center gap-1 sm:inline-flex sm:w-auto">
                        <input type="hidden" name="portalUserId" value={pu.id} />
                        <input type="hidden" name="fromClientId" value={client.id} />
                        <select name="clientId" aria-label="Add another client account to this login" defaultValue="" className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-1.5 py-0.5 text-[0.71875rem]">
                          <option value="" disabled>Add another account</option>
                          {mergeCandidates.map((c) => (
                            <option key={c.id} value={c.id}>{accountName(c)}</option>
                          ))}
                        </select>
                        <SubmitButton bare className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-0.5 text-[0.71875rem] font-semibold text-[var(--accent)]">Add</SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Closed by default: one primary action per page, and no open
              password field. */}
          <details className="group">
            <summary className="cursor-pointer list-none text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline [&::-webkit-details-marker]:hidden">
              {portalUsers.length > 0 ? "Add another portal login" : "Create a portal login"}
            </summary>
            <div className="mt-3">
              <form action={createPortalUserAction} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="clientId" value={client.id} />
                <label className="block">
                  <span className={labelClass}>Full name <span className="text-red-600 dark:text-red-400">*</span></span>
                  <input name="name" required className={boxClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Email they sign in with <span className="text-red-600 dark:text-red-400">*</span></span>
                  <input name="email" type="email" required className={boxClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>What they are at the client</span>
                  <select name="role" defaultValue="IT_OFFICER" className={boxClass}>
                    <option value="IT_OFFICER">IT Officer</option>
                    <option value="ORG_ADMIN">Organization Administrator</option>
                    <option value="MEMBER">Member</option>
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>Temporary password, at least 8 characters <span className="text-red-600 dark:text-red-400">*</span></span>
                  <input name="password" type="text" required minLength={8} className={boxClass} />
                </label>
                <SubmitButton bare className="btn-premium-secondary justify-self-start rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold sm:col-span-2">Create portal login</SubmitButton>
              </form>
            </div>
          </details>
          </div>
        </div>
      ) : null}


        </div>

        <div className="order-first min-w-0 lg:sticky lg:top-4 lg:self-start">
          <RecordSummaryRail
            party={{
              title: "Contact",
              name: client.fullName,
              phone: client.phone,
              lines: [
                client.email,
                client.organization && client.organization !== clientDisplayName(client) ? client.organization : null,
                client.address,
                client.accountNumber ? `Account ${client.accountNumber}` : null,
              ],
            }}
            headline={statement
              ? { label: "They owe", value: formatMoney(statement.totals.outstanding, statement.currency), tone: statement.totals.outstanding > 0 ? "crit" : "good" }
              : hasJobs
                ? { label: `${sw.Works} so far`, value: String(totalJobs) }
                : { label: "Client since", value: plainDate(client.createdAt) }}
            rows={[
              ...(client.wholesale ? [{ label: "Prices", value: "Wholesale" }] : []),
              ...(client.creditLimit != null && canSeeFinancials ? [{ label: "Credit limit", value: formatMoney(client.creditLimit, org.baseCurrency) }] : []),
              ...(hasJobs
                ? [
                    // Already the headline when there is no statement to lead with.
                    ...(statement ? [{ label: `${sw.Works} so far`, value: totalJobs }] : []),
                    { label: "Still open", value: openJobs },
                    { label: "Finished", value: completedJobs },
                    { label: "Share finished", value: `${completionRate.toFixed(0)}%` },
                  ]
                : []),
              ...(statement
                ? [
                    { label: "Billed", value: formatMoney(statement.totals.billed, statement.currency) },
                    ...(statement.totals.credited
                      ? [{ label: "Credited", value: formatMoney(statement.totals.credited, statement.currency) }]
                      : []),
                    { label: "Paid", value: formatMoney(statement.totals.paid, statement.currency) },
                    ...(uninvoicedWork > 0
                      ? [{ label: "Work not yet invoiced", value: formatMoney(uninvoicedWork, statement.currency) }]
                      : []),
                  ]
                : []),
              // Already the headline for a business with no repairs and no statement.
              ...(statement || hasJobs ? [{ label: "Client since", value: plainDate(client.createdAt) }] : []),
              { label: "Last activity", value: plainDate(latestActivity) },
            ] as SummaryRow[]}
          />
        </div>
      </div>
    </div>
  );
}
