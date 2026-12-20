import { shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { canOpenPage } from "@/lib/nav/page-access";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { CampaignType, CampaignStatus, CampaignContactStatus } from "@prisma/client";
import { getCurrentUserRole } from "@/lib/session";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { RowActionsMenu, MenuSection, MenuActionButton, MenuActionLink, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SendCampaignButton } from "@/components/shared/SendCampaignButton";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { buttonClasses } from "@/components/ui/Button";
import { DisclosureProvider, DisclosureTrigger, DisclosurePanel, DisclosureClose } from "@/components/shared/DisclosureRegion";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { Panel, PanelButton, RecordPanels } from "./RecordPanels";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatEATDate, formatEATDateTime } from "@/lib/date-eat";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchChoiceFor, branchForNewRecord, branchLimit, branchWhere } from "@/lib/branches/scope";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { clientDisplayName } from "@/lib/client-name";
import { SubmitButton } from "@/components/ui/SubmitButton";
const CAMPAIGN_STATUSES: CampaignStatus[] = ["DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"];
import { CAMPAIGN_TYPE_LABEL, personalised, wallTimeIn, wallTimeValue } from "@/lib/campaigns/rules";
import { CampaignFields } from "@/components/sales/CampaignFields";
import { EXAMPLE_NAME, messageNotes } from "@/lib/campaigns/message-notes";
import { AudiencePicker } from "@/components/sales/AudiencePicker";
import { TestSendForm } from "@/components/sales/TestSendForm";
import { updateCampaignAction } from "./actions";
import { loadOrgZone } from "@/lib/org-zone";
import { readFailed } from "@/lib/read-failed";
const CONTACT_STATUSES: CampaignContactStatus[] = ["PENDING", "SENT", "OPENED", "RESPONDED", "OPTED_OUT"];

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT:     "neutral",
  ACTIVE:    "success",
  PAUSED:    "warning",
  COMPLETED: "info",
  CANCELLED: "danger",
};

// What the stored status reads as on the screen.
const STATUS_LABELS: Record<CampaignStatus, string> = {
  DRAFT:     "Draft",
  ACTIVE:    "Active",
  PAUSED:    "Paused",
  COMPLETED: "Finished",
  CANCELLED: "Cancelled",
};

const CONTACT_STATUS_LABELS: Record<CampaignContactStatus, string> = {
  PENDING:   "Waiting",
  SENT:      "Sent",
  OPENED:    "Opened",
  RESPONDED: "Replied",
  OPTED_OUT: "Asked to stop",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const quietButton =
  "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";

const CONTACT_STATUS_TONES: Record<string, BadgeTone> = {
  PENDING:   "neutral",
  SENT:      "info",
  OPENED:    "info",
  RESPONDED: "success",
  OPTED_OUT: "danger",
};

const SENT_LIKE: CampaignContactStatus[] = ["SENT", "OPENED", "RESPONDED"];

export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { user } = await getCurrentUserRole();
  if (!canOpenPage("/sales/campaigns", user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;
  const db = orgDb(orgId);

  const sp = await searchParams;
  const selectedId = sp.id ?? null;
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  const statusFilter = CAMPAIGN_STATUSES.includes(sp.status as CampaignStatus) ? (sp.status as CampaignStatus) : null;
  const q = (sp.q ?? "").trim();

  async function createCampaign(fd: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    await assertModule(actorOrgId, "SALES");
    // A server action is callable on its own; the page's render gate never runs.
    if (!canOpenPage("/sales/campaigns", actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(actorOrgId);
    const name = fd.get("name") as string;
    const type = fd.get("type") as CampaignType;
    const subject = (fd.get("subject") as string) || null;
    const body = fd.get("body") as string;
    const scheduledAt = fd.get("scheduledAt") as string;
    if (!name || !type || !body) {
      redirect(`/sales/campaigns?error=${encodeURIComponent("A campaign needs a name, a type and a message.")}`);
    }
    // The maker's branch; someone who sees every branch chooses (ADR-012).
    const branchId = await branchForNewRecord(prisma, actorOrgId, { branchId: branchChoiceFor(actor, fd.get("branchId") as string | null) });
    await db.campaign.create({
      data: {
        orgId: actorOrgId, branchId, name, type, subject, body, createdById: actor.id,
        scheduledAt: wallTimeIn(scheduledAt, await loadOrgZone(actorOrgId)),
      },
    });
    revalidatePath("/sales/campaigns");
  }

  async function updateStatus(fd: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    await assertModule(actorOrgId, "SALES");
    // A server action is callable on its own; the page's render gate never runs.
    if (!canOpenPage("/sales/campaigns", actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(actorOrgId);
    const id = fd.get("id") as string;
    const status = fd.get("status") as CampaignStatus;
    if (!CAMPAIGN_STATUSES.includes(status)) return;
    const campaign = await db.campaign.findFirst({ where: { id, ...branchWhere(actor) } });
    if (!campaign) return;
    // Back to draft only before anything has gone out: a draft can be edited,
    // and the schedule sends a due draft (AN1).
    if (status === "DRAFT" && (campaign.startedAt || (await db.campaignContact.count({ where: { campaignId: id, status: "SENT" } })) > 0)) return;
    const extra: Record<string, Date | null> = {};
    if (status === "ACTIVE" && !campaign.startedAt) extra.startedAt = new Date();
    if (status === "COMPLETED") extra.completedAt = new Date();
    await db.campaign.update({ where: { id }, data: { status, ...extra } });
    revalidatePath("/sales/campaigns");
  }

  async function deleteCampaign(fd: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    await assertModule(actorOrgId, "SALES");
    // A server action is callable on its own; the page's render gate never runs.
    if (!canOpenPage("/sales/campaigns", actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(actorOrgId);
    const id = fd.get("id") as string;
    const campaign = await db.campaign.findFirst({ where: { id, ...branchWhere(actor) }, select: { id: true } });
    if (!campaign) return;
    // Messages already went out: deleting would erase the record of who was
    // contacted. Cancel it instead.
    const sentCount = await db.campaignContact.count({
      where: { campaignId: id, OR: [{ status: { in: SENT_LIKE } }, { sentAt: { not: null } }] },
    });
    if (sentCount > 0) {
      redirect(`/sales/campaigns?error=${encodeURIComponent("This campaign has already sent messages, so it cannot be deleted. Cancel it instead.")}`);
    }
    await db.campaign.delete({ where: { id } });
    revalidatePath("/sales/campaigns");
  }

  async function updateContactStatus(fd: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    await assertModule(actorOrgId, "SALES");
    if (!canOpenPage("/sales/campaigns", actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const id = fd.get("id") as string;
    const status = fd.get("status") as CampaignContactStatus;
    const updates: Record<string, Date> = {};
    if (status === "SENT") updates.sentAt = new Date();
    if (status === "OPENED") updates.openedAt = new Date();
    if (status === "RESPONDED") updates.repliedAt = new Date();
    // Tenant scope — an id from another org must not be writable.
    // And a branch's campaigns are its own (ADR-012).
    const visible = await prisma.campaignContact.findFirst({ where: { id, orgId: actorOrgId, campaign: branchWhere(actor) }, select: { id: true } });
    if (!visible) return;
    await prisma.campaignContact.updateMany({ where: { id, orgId: actorOrgId }, data: { status, ...updates } });
    // Opted out by hand (they rang, or answered an SMS) is the same promise
    // as a STOP reply: no later campaign reaches that person either.
    if (status === "OPTED_OUT") {
      const contact = await prisma.campaignContact.findFirst({ where: { id, orgId: actorOrgId }, select: { clientId: true, leadId: true } });
      if (contact?.clientId) await prisma.client.updateMany({ where: { id: contact.clientId, orgId: actorOrgId, campaignOptOutAt: null }, data: { campaignOptOutAt: new Date() } });
      if (contact?.leadId) await prisma.lead.updateMany({ where: { id: contact.leadId, orgId: actorOrgId, campaignOptOutAt: null }, data: { campaignOptOutAt: new Date() } });
    }
    revalidatePath("/sales/campaigns");
  }

  const scope = branchWhere(user);
  const where = {
    ...scope,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
  };

  const total = await db.campaign.count({ where }).catch(readFailed("(app)/sales/campaigns/page.tsx", 0));
  const pageView = paginationView(page, total, pageSize);

  const campaigns = await db.campaign.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: pageView.skip,
    take: pageView.take,
    include: { _count: { select: { contacts: true } }, contacts: { select: { status: true } } },
  });

  let selected = selectedId ? campaigns.find((c) => c.id === selectedId) : null;
  if (!selected && selectedId) {
    selected = await db.campaign.findFirst({
      where: { id: selectedId, ...scope },
      include: { _count: { select: { contacts: true } }, contacts: { select: { status: true } } },
    });
  }

  const contacts = selected
    ? await prisma.campaignContact.findMany({
        where: { campaignId: selected.id },
        orderBy: { createdAt: "asc" },
        include: {
          lead: { select: { fullName: true, phone: true, email: true, status: true, organization: true } },
          client: { select: { fullName: true, phone: true, email: true, organization: true } },
        },
      })
    : [];

  // ── KPIs stay whole-dataset (lightweight count/groupBy queries, no contact rows loaded) ──
  const [totalActive, totalContacts, contactStats, statusStats] = await Promise.all([
    db.campaign.count({ where: { ...where, status: "ACTIVE" } }).catch(readFailed("(app)/sales/campaigns/page.tsx", 0)),
    db.campaignContact.count({ where: { orgId, campaign: scope } }).catch(readFailed("(app)/sales/campaigns/page.tsx", 0)),
    db.campaignContact.groupBy({
      by: ["status"],
      where: { orgId, campaign: scope },
      _count: { status: true },
    }).catch(readFailed("(app)/sales/campaigns/page.tsx", [])),
    db.campaign.groupBy({
      by: ["status"],
      where: { orgId, ...scope },
      _count: { status: true },
    }).catch(readFailed("(app)/sales/campaigns/page.tsx", [])),
  ]);

  const branches = branchLimit(user) === null
    ? await prisma.branch.findMany({ where: { orgId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } })
    : [];

  const contactStatMap = new Map(contactStats.map((s) => [s.status, s._count.status]));
  const statusStatMap = new Map(statusStats.map((s) => [s.status, s._count.status]));

  const totalSent = (contactStatMap.get("SENT") ?? 0) + (contactStatMap.get("OPENED") ?? 0) + (contactStatMap.get("RESPONDED") ?? 0);
  const totalOpened = (contactStatMap.get("OPENED") ?? 0) + (contactStatMap.get("RESPONDED") ?? 0);
  const totalResponded = contactStatMap.get("RESPONDED") ?? 0;

  const statusCounts: Record<string, number> = {};
  for (const [status, count] of statusStatMap) {
    statusCounts[status] = count;
  }

  // In the list no campaign is chosen, so its links carry none.
  const campaignsHrefFilters = {
    id: "",
    status: statusFilter ?? "",
    q,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const campaignsHref = pageHrefBuilder("/sales/campaigns", campaignsHrefFilters);
  const campaignsHrefSize = sizeHrefBuilder("/sales/campaigns", campaignsHrefFilters);

  function href(next: { id?: string | null; status?: CampaignStatus | null; q?: string }) {
    const params = new URLSearchParams();
    const id = next.id === undefined ? selectedId : next.id;
    const status = next.status === undefined ? statusFilter : next.status;
    const search = next.q === undefined ? q : next.q;
    if (id) params.set("id", id);
    if (status) params.set("status", status);
    if (search) params.set("q", search);
    const query = params.toString();
    return query ? `/sales/campaigns?${query}` : "/sales/campaigns";
  }

  const hasFilters = Boolean(statusFilter) || Boolean(q);
  const allCount = CAMPAIGN_STATUSES.reduce((sum, s) => sum + (statusCounts[s] ?? 0), 0);

  const statusTabs = [
    { key: "all", label: "All", count: allCount, href: href({ id: null, status: null }), active: !statusFilter },
    ...CAMPAIGN_STATUSES.map((s) => ({
      key: s,
      label: STATUS_LABELS[s],
      count: statusCounts[s] ?? 0,
      href: href({ id: null, status: s }),
      active: statusFilter === s,
    })),
  ];

  const selectedSent      = selected ? contacts.filter((c) => SENT_LIKE.includes(c.status)).length : 0;
  const selectedOpened    = selected ? contacts.filter((c) => ["OPENED", "RESPONDED"].includes(c.status)).length : 0;
  const selectedReplied   = selected ? contacts.filter((c) => c.status === "RESPONDED").length : 0;
  const selectedPending   = selected ? contacts.filter((c) => c.status === "PENDING").length : 0;

  // The message is shown as its first contact will read it, else an example.
  const previewName = contacts.map((c) => (c.lead ?? c.client)?.fullName).find(Boolean) ?? EXAMPLE_NAME;
  const selectedNotes = selected ? messageNotes(selected.type, selected.body, previewName) : { length: null, warnings: [] };
  const orgZone = selected ? await loadOrgZone(orgId) : "UTC";

  // Named so the status editor is reachable in the desktop table AND mobile card.
  // Reach the person, or open their lead or client record.
  const renderContactMenu = (cc: (typeof contacts)[number]) => {
    const person = cc.lead ?? cc.client;
    return (
      <RowActionsMenu label={`Actions for ${person?.fullName ?? "this person"}`} size="compact">
        <ContactMenuItems phone={person?.phone} email={person?.email} />
        <MenuSection label="Their record" />
        {cc.leadId ? (
          <MenuActionLink href={`/sales/leads/${shortId(cc.leadId)}`} icon="open">Open lead</MenuActionLink>
        ) : cc.clientId ? (
          <MenuActionLink href={`/clients/${shortId(cc.clientId)}`} icon="open">Open client</MenuActionLink>
        ) : null}
      </RowActionsMenu>
    );
  };

  const renderContactStatus = (cc: (typeof contacts)[number]) => (
    <form action={updateContactStatus} className="flex items-center justify-end gap-1.5">
      <input type="hidden" name="id" value={cc.id} />
      <select name="status" defaultValue={cc.status} aria-label={`Status for ${(cc.lead ?? cc.client)?.fullName ?? "this person"}`}
        className="rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.75rem] outline-none focus:border-[var(--accent)]/50">
        {CONTACT_STATUSES.map((s) => <option key={s} value={s}>{CONTACT_STATUS_LABELS[s]}</option>)}
      </select>
      <SubmitButton bare title="Save status"
 className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="20 6 9 17 4 12"/></svg>
      </SubmitButton>
    </form>
  );

  // The status changes and the delete, the same in a list row and on the record.
  const campaignMenuItems = (c: { id: string; status: CampaignStatus; startedAt: Date | null }) => (
    <>
      <MenuSection label="Change status" />
      <div className="py-1">
        {CAMPAIGN_STATUSES.filter((s) => s !== c.status && !(s === "DRAFT" && c.startedAt)).map((s) => (
          <form key={s} action={updateStatus}>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="status" value={s} />
            <MenuActionButton icon="save" tone={s === "CANCELLED" ? "danger" : s === "ACTIVE" ? "success" : "default"}>
              Mark as {STATUS_LABELS[s].toLowerCase()}
            </MenuActionButton>
          </form>
        ))}
      </div>
      <MenuDestructiveRow>
        <form action={deleteCampaign}>
          <input type="hidden" name="id" value={c.id} />
          <ConfirmSubmitButton
            message="Delete this campaign and its list of people?"
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400"
          >
            Delete campaign
          </ConfirmSubmitButton>
        </form>
      </MenuDestructiveRow>
    </>
  );

  // ══ A chosen campaign: the record ══
  if (selected) {
    // A paused campaign is not sent until it is resumed; the server refuses it too.
    const canSend = selected.type !== "CALL" && selectedPending > 0 && selected.status !== "CANCELLED" && selected.status !== "COMPLETED" && selected.status !== "PAUSED";
    const canTest = selected.type !== "CALL" && selected.status !== "CANCELLED" && selected.status !== "COMPLETED";
    const canAddPeople = selected.status !== "CANCELLED" && selected.status !== "COMPLETED";
    const canEdit = selected.status === "DRAFT";
    // The number has its own line as a call link; this says which list they came from.
    const whoAndKind = (cc: (typeof contacts)[number]) => (cc.lead ? "Lead" : "Client");

    return (
      <RecordPanels>
        <section className="space-y-4 pb-24 lg:pb-8">
          <FormErrorBanner message={sp.error} />

          <RecordActionBar
            backHref={href({ id: null })}
            title={selected.name}
            status={{ label: STATUS_LABELS[selected.status] ?? selected.status, tone: toneFor(STATUS_TONES, selected.status) }}
            secondary={
              canTest || canEdit ? (
                <>
                  {canTest ? <PanelButton panel="test" className={quietButton}>Send a test</PanelButton> : null}
                  {canEdit ? <PanelButton panel="edit" className={quietButton}>Edit</PanelButton> : null}
                </>
              ) : null
            }
            primary={canSend ? <SendCampaignButton campaignId={selected.id} pendingCount={selectedPending} /> : null}
            overflow={
              <RowActionsMenu label={`Actions for ${selected.name}`} size="compact">
                {campaignMenuItems(selected)}
              </RowActionsMenu>
            }
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              {canEdit ? (
                <Panel panel="edit" title="Edit this campaign">
                  <form action={updateCampaignAction} className="p-4">
                    <input type="hidden" name="id" value={selected.id} />
                    <CampaignFields
                      key={selected.id}
                      defaults={{
                        name: selected.name,
                        type: selected.type,
                        subject: selected.subject,
                        body: selected.body,
                        scheduledAt: wallTimeValue(selected.scheduledAt, orgZone),
                      }}
                    />
                    <div className="mt-3">
                      <SubmitButton size="sm" className="px-4 font-bold">Save changes</SubmitButton>
                    </div>
                  </form>
                </Panel>
              ) : null}

              {canTest ? (
                <Panel panel="test" title="Send a test to yourself first">
                  <div className="p-4">
                    <TestSendForm key={selected.id} campaignId={selected.id} email={selected.type === "EMAIL"} />
                  </div>
                </Panel>
              ) : null}

              <section className={cardClass}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                  <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">{selected.type === "CALL" ? "What to say" : "The message"}</h2>
                  {selectedNotes.length ? <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{selectedNotes.length}</p> : null}
                </div>
                <div className="px-4 py-3">
                  {selected.type !== "CALL" ? (
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">As {previewName} will read it</p>
                  ) : null}
                  {selected.subject ? (
                    <p className="mt-1 text-[0.8125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{selected.subject}</p>
                  ) : null}
                  <p className="mt-1 whitespace-pre-wrap text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{personalised(selected.body, previewName)}</p>
                  {selected.status === "DRAFT" && selectedNotes.warnings.length > 0 ? (
                    <ul className="mt-2 space-y-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                      {selectedNotes.warnings.map((w) => <li key={w}>{w}</li>)}
                    </ul>
                  ) : null}
                </div>
              </section>

              <section className={cardClass}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                  <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">Who it goes to</h2>
                  <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                    {contacts.length} {contacts.length === 1 ? "person" : "people"}{selectedPending > 0 ? `, ${selectedPending} waiting` : ""}
                  </p>
                </div>
                {canAddPeople ? (
                  <div className="border-b border-[var(--line)]">
                    <AudiencePicker key={selected.id} campaignId={selected.id} />
                  </div>
                ) : null}
                <DataTable stickyHeader
                  frameless
                  dense
                  rows={contacts}
                  getRowKey={(cc) => cc.id}
                  empty="Nobody has been added yet."
                  renderMobileCard={(cc) => {
                    const person = cc.lead ?? cc.client;
                    if (!person) return null;
                    return (
                      <div className="px-4 py-3">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0 truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{clientDisplayName(person)}</p>
                          <StatusBadge tone={toneFor(CONTACT_STATUS_TONES, cc.status)}>{CONTACT_STATUS_LABELS[cc.status]}</StatusBadge>
                        </div>
                        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                          {whoAndKind(cc)}
                          {cc.sentAt ? `, sent ${formatEATDate(cc.sentAt)}` : ""}
                          {cc.repliedAt ? `, replied ${formatEATDate(cc.repliedAt)}` : ""}
                        </p>
                        {person.phone ? <PhoneLinks phone={person.phone} /> : null}
                        {/* Status editor reachable on mobile (was desktop-table-only). */}
                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          {renderContactStatus(cc)}
                          {renderContactMenu(cc)}
                        </div>
                      </div>
                    );
                  }}
                  columns={[
                    {
                      key: "contact",
                      header: "Person",
                      cell: (cc) => {
                        const person = cc.lead ?? cc.client;
                        if (!person) return null;
                        return (
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--ink)]">{clientDisplayName(person)}</p>
                            <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{whoAndKind(cc)}</p>
                            {person.phone ? <PhoneLinks phone={person.phone} /> : null}
                          </div>
                        );
                      },
                    },
                    {
                      key: "status",
                      header: "Status",
                      cell: (cc) => <StatusBadge tone={toneFor(CONTACT_STATUS_TONES, cc.status)}>{CONTACT_STATUS_LABELS[cc.status]}</StatusBadge>,
                    },
                    {
                      key: "sent",
                      header: "Sent",
                      headerClassName: "hidden xl:table-cell",
                      className: "hidden whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
                      cell: (cc) => cc.sentAt ? formatEATDate(cc.sentAt) : <span className="opacity-30">—</span>,
                    },
                    {
                      key: "replied",
                      header: "Replied",
                      className: "whitespace-nowrap text-[0.75rem]",
                      cell: (cc) => cc.repliedAt
                        ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatEATDate(cc.repliedAt)}</span>
                        : <span className="text-[var(--ink-muted)]/30">—</span>,
                    },
                  ]}
                  actions={(cc) => (
                    <div className="flex items-center justify-end gap-1.5">
                      {renderContactStatus(cc)}
                      {renderContactMenu(cc)}
                    </div>
                  )}
                />
              </section>
            </div>

            <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
              <RecordSummaryRail
                headline={{ label: "People on this campaign", value: String(selected._count.contacts) }}
                rows={[
                  { label: "Sent", value: selectedSent },
                  { label: "Waiting", value: selectedPending },
                  { label: "Opened", value: selectedOpened },
                  { label: "Replied", value: selectedReplied },
                  { label: "Sent by", value: CAMPAIGN_TYPE_LABEL[selected.type] },
                  ...(selected.type !== "CALL"
                    ? [{ label: "Send time", value: selected.scheduledAt ? formatEATDateTime(selected.scheduledAt) : "Not set" }]
                    : []),
                  { label: "Created", value: formatEATDate(selected.createdAt) },
                  ...(selected.startedAt ? [{ label: "Started", value: formatEATDate(selected.startedAt) }] : []),
                  ...(selected.completedAt ? [{ label: "Finished", value: formatEATDate(selected.completedAt) }] : []),
                ]}
              />
            </div>
          </div>
        </section>
      </RecordPanels>
    );
  }

  // ══ No campaign chosen: the list ══
  type CampaignRow = (typeof campaigns)[number];
  const sentOf = (c: CampaignRow) => c.contacts.filter((cc) => SENT_LIKE.includes(cc.status)).length;
  const repliedOf = (c: CampaignRow) => c.contacts.filter((cc) => cc.status === "RESPONDED").length;
  const whenOf = (c: CampaignRow) =>
    c.status === "DRAFT" && c.scheduledAt
      ? `Sends ${formatEATDateTime(c.scheduledAt)}`
      : c.startedAt
        ? `Started ${formatEATDate(c.startedAt)}`
        : `Created ${formatEATDate(c.createdAt)}`;
  const renderCampaignActions = (c: CampaignRow) => (
    <RowActionsMenu label={`Actions for ${c.name}`}>
      <MenuActionLink href={href({ id: c.id })} icon="open">Open</MenuActionLink>
      {campaignMenuItems(c)}
    </RowActionsMenu>
  );

  return (
    <DisclosureProvider>
      <section className="space-y-4 pb-24 lg:pb-8">
        <FormErrorBanner message={sp.error} />

        <StatCards
          columns={4}
          cards={[
            { key: "total", label: "Campaigns", value: total, sub: hasFilters ? "in this view" : undefined, muted: total === 0 },
            { key: "active", label: "Active", value: totalActive, tone: "good", muted: totalActive === 0 },
            { key: "reached", label: "People sent to", value: totalSent, sub: `of ${totalContacts} added`, muted: totalSent === 0 },
            { key: "replies", label: "Replies", value: totalResponded, sub: `${totalOpened} opened`, muted: totalResponded === 0 },
          ]}
        />

        <DocListToolbar
          action="/sales/campaigns"
          q={q}
          hidden={{
            status: statusFilter ?? "",
            size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
          }}
          clearHref={href({ id: null, q: "" })}
          label="Search campaigns"
          placeholder="Search by campaign name"
          phonePlaceholder="Search campaigns"
          tabs={statusTabs}
          primary={
            <DisclosureTrigger
              className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
              label="New campaign"
              openLabel="Close"
            />
          }
          phonePrimary={
            <DisclosureTrigger
              className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
              label="New campaign"
              openLabel="Close"
            />
          }
        />

        {/* ── New campaign ── */}
        <DisclosurePanel>
          <section className={cardClass}>
            <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">New campaign</h2>
            <form action={createCampaign} className="p-4">
              <CampaignFields />
              {branchLimit(user) === null && branches.length > 1 && (
                <div className="mt-3">
                  <label htmlFor="campaign-branch" className="mb-1 block text-xs font-semibold text-[var(--ink-muted)]">Branch</label>
                  <select id="campaign-branch" name="branchId" defaultValue={user.branchId ?? ""} className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]">
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Applies to leads, not clients.</p>
                </div>
              )}
              <div className="mt-3 flex items-center gap-3">
                <SubmitButton size="sm" className="px-4 font-bold">Create campaign</SubmitButton>
                <DisclosureClose className={buttonClasses("secondary", "sm")}>Cancel</DisclosureClose>
              </div>
            </form>
          </section>
        </DisclosurePanel>

        <DataTable stickyHeader
          rows={campaigns}
          getRowKey={(c) => c.id}
          empty={
            hasFilters ? (
              <>No campaigns match. <Link href="/sales/campaigns" className="text-[var(--accent)] hover:underline">Show all campaigns</Link></>
            ) : (
              <>No campaigns yet. <DisclosureTrigger className="text-[var(--accent)] hover:underline" label="New campaign" /></>
            )
          }
          columns={[
            {
              key: "campaign",
              header: "Campaign",
              cell: (c) => (
                <Link href={href({ id: c.id })} className="font-semibold text-[var(--ink)] hover:underline [overflow-wrap:anywhere]">{c.name}</Link>
              ),
            },
            {
              key: "type",
              header: "Sent by",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (c) => CAMPAIGN_TYPE_LABEL[c.type],
            },
            {
              key: "people",
              header: "People",
              align: "right",
              className: "font-semibold tabular-nums text-[var(--ink)]",
              cell: (c) => c._count.contacts,
            },
            {
              key: "sent",
              header: "Sent",
              align: "right",
              className: "tabular-nums text-[var(--ink-muted)]",
              cell: (c) => sentOf(c),
            },
            {
              key: "replied",
              header: "Replied",
              align: "right",
              className: "tabular-nums text-[var(--ink-muted)]",
              cell: (c) => repliedOf(c),
            },
            {
              key: "status",
              header: "Status",
              cell: (c) => <StatusBadge tone={toneFor(STATUS_TONES, c.status)}>{STATUS_LABELS[c.status] ?? c.status}</StatusBadge>,
            },
            {
              key: "when",
              header: "When",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
              cell: (c) => whenOf(c),
            },
          ]}
          renderMobileCard={(c) => (
            <div className="relative">
              <Link href={href({ id: c.id })} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{c.name}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">
                    {c._count.contacts} {c._count.contacts === 1 ? "person" : "people"}
                  </p>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                  <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {CAMPAIGN_TYPE_LABEL[c.type]}, {sentOf(c)} sent, {repliedOf(c)} replied
                  </p>
                  <StatusBadge tone={toneFor(STATUS_TONES, c.status)}>{STATUS_LABELS[c.status] ?? c.status}</StatusBadge>
                </div>
              </Link>
              <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderCampaignActions(c)}</div>
            </div>
          )}
          actions={renderCampaignActions}
        />

        <TablePagination
          page={pageView.page}
          totalPages={pageView.totalPages}
          rangeStart={pageView.rangeStart}
          rangeEnd={pageView.rangeEnd}
          total={pageView.total}
          unit="campaigns"
          hrefForPage={campaignsHref}
          pageSize={pageSize}
          hrefForSize={campaignsHrefSize}
        />
      </section>
    </DisclosureProvider>
  );
}
