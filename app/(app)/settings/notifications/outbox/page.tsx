import { redirect } from "next/navigation";
import Link from "next/link";

import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";

import { Prisma, OutboundMessageChannel, OutboundMessageStatus, OutboundMessageType } from "@prisma/client";

import { metaErrorCodeFromText, oneMessageWords } from "@/lib/notifications/meta-error";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { outboxBranchWhere } from "@/lib/communications/outbox-scope";
import { branchLimit } from "@/lib/branches/scope";
import { revalidateCommunicationsOutbox } from "@/lib/communications/revalidate";
import { deliverOutboundMessageForOrg, discardMessage, getOutboxRetryLimit, retryDueOutboundMessages } from "@/lib/notifications/whatsapp-outbox";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { formatEATDateTime } from "@/lib/date-eat";
import { plainCode } from "@/lib/ui/plain-words";
export const dynamic = "force-dynamic";

type SearchParams = {
  channel?: string;
  status?: string;
  type?: string;
  q?: string;
  page?: string;
  size?: string;
};

const CHANNELS = Object.values(OutboundMessageChannel);
const STATUSES = Object.values(OutboundMessageStatus);
const TYPES = Object.values(OutboundMessageType);

import { PAGE_SIZE, parsePageSize } from "@/lib/pagination";
import { icontains } from "@/lib/db/search";

// What a person reads for each stored status. The stored value never changes.
const STATUS_WORDS: Record<string, string> = {
  SENT: "Sent",
  PENDING: "Waiting",
  FAILED: "Not sent",
  DEAD: "Gave up",
  // A dry-run reminder: the real message, never delivered.
  PREVIEW: "Preview only",
};

const STATUS_TONE: Record<string, BadgeTone> = {
  SENT: "success",
  PENDING: "warning",
  FAILED: "danger",
  DEAD: "neutral",
  PREVIEW: "sky",
};

const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP: "WhatsApp",
  EMAIL:    "Email",
  SMS:      "SMS",
};

/** May this person act on this message (finding 90)? */
async function messageInScope(user: { role: string; branchId?: string | null }, orgId: string, id: string) {
  const row = await prisma.outboundMessage.findFirst({ where: { id, orgId, AND: [outboxBranchWhere(user)] }, select: { id: true } });
  return Boolean(row);
}

function isGoodDelivery(status: string | null | undefined) {
  return status === "delivered" || status === "read";
}

function StatusPill({ status }: { status: string }) {
  return <StatusBadge tone={toneFor(STATUS_TONE, status)}>{STATUS_WORDS[status] ?? plainCode(status)}</StatusBadge>;
}

export default async function OutboxPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (!(user.role === "ADMIN" || user.role === "OPS")) {
    redirect("/dashboard");
  }

  const filters = await searchParams;
  const channel = CHANNELS.includes(filters.channel as OutboundMessageChannel)
    ? (filters.channel as OutboundMessageChannel)
    : null;
  const status = STATUSES.includes(filters.status as OutboundMessageStatus)
    ? (filters.status as OutboundMessageStatus)
    : null;
  const type = TYPES.includes(filters.type as OutboundMessageType)
    ? (filters.type as OutboundMessageType)
    : null;
  const q = typeof filters.q === "string" ? filters.q.trim() : "";
  const page = Math.max(1, Number.parseInt(filters.page ?? "1", 10) || 1);
  const pageSize = parsePageSize(filters.size);

  // Staff limited to a branch see that branch's messages only (finding 90).
  const scope: Prisma.OutboundMessageWhereInput = { orgId, AND: [outboxBranchWhere(user)] };
  const where: Prisma.OutboundMessageWhereInput = {
    ...scope,
    ...(channel ? { channel } : {}),
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(q
      ? {
          OR: [
            { id: icontains(q) },
            { to: icontains(q) },
            { providerMessageId: icontains(q) },
            { lastError: icontains(q) },
          ],
        }
      : {}),
  };

  const [rows, counts, filteredTotal] = await Promise.all([
    prisma.outboundMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        channel: true,
        type: true,
        status: true,
        to: true,
        nextAttemptAt: true,
        sentAt: true,
        lastAttemptAt: true,
        createdAt: true,
        providerDeliveryStatus: true,
        providerDeliveryErrorCode: true,
        providerDeliveryError: true,
        lastErrorCode: true,
        lastError: true,
      },
    }),
    prisma.outboundMessage.groupBy({
      by: ["status"],
      _count: { status: true },
      where: scope,
    }),
    prisma.outboundMessage.count({ where }),
  ]);

  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count.status]));
  const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));
  const rangeStart = filteredTotal === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, filteredTotal);

  // Preserve active filters when moving between pages.
  function sizeHref(targetSize: number) {
    const sp = new URLSearchParams({
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(q ? { q } : {}),
      ...(targetSize !== PAGE_SIZE ? { size: String(targetSize) } : {}),
    });
    const qs = sp.toString();
    return qs ? `${COMMUNICATIONS_ROUTES.outbox}?${qs}` : COMMUNICATIONS_ROUTES.outbox;
  }

  function pageHref(targetPage: number) {
    const params = new URLSearchParams({
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(q ? { q } : {}),
      ...(pageSize !== PAGE_SIZE ? { size: String(pageSize) } : {}),
      ...(targetPage > 1 ? { page: String(targetPage) } : {}),
    });
    const qs = params.toString();
    return qs ? `${COMMUNICATIONS_ROUTES.outbox}?${qs}` : COMMUNICATIONS_ROUTES.outbox;
  }

  async function retryNowAction() {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!(user.role === "ADMIN" || user.role === "OPS")) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (branchLimit(user)) {
      // Only this branch's messages: the org-wide sweep would send every
      // branch's (finding 90).
      const due = await prisma.outboundMessage.findMany({
        where: { orgId, AND: [outboxBranchWhere(user)], status: { in: ["PENDING", "FAILED"] }, nextAttemptAt: { lte: new Date() } },
        orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
        take: getOutboxRetryLimit(25),
        select: { id: true },
      });
      for (const row of due) await deliverOutboundMessageForOrg(row.id, orgId);
    } else {
      await retryDueOutboundMessages(getOutboxRetryLimit(25), { orgId });
    }
    revalidateCommunicationsOutbox();
  }

  async function retryOneAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (!(user.role === "ADMIN" || user.role === "OPS")) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const id = String(formData.get("id") ?? "");
    if (!id || !(await messageInScope(user, orgId, id))) return;
    await deliverOutboundMessageForOrg(id, orgId);
    revalidateCommunicationsOutbox();
  }

  async function markDeadAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(user.role === "ADMIN" || user.role === "OPS")) redirect("/dashboard");
    const id = String(formData.get("id") ?? "");
    if (!id || !(await messageInScope(user, orgId, id))) return;
    await discardMessage(orgId, id);
    revalidateCommunicationsOutbox();
  }

  const totalCount = counts.reduce((sum, c) => sum + c._count.status, 0);

  // Named so the same overflow menu renders in the desktop table AND mobile card.
  const renderRowActions = (r: (typeof rows)[number]) => {
    if (r.status === "SENT") return null;
    const canDiscard = r.status !== "DEAD";
    return (
      <RowActionsMenu label="Message actions" size="compact">
        <div className="px-3 py-1">
          <form action={retryOneAction}>
            <input type="hidden" name="id" value={r.id} />
            <MenuActionButton icon="open">Try again now</MenuActionButton>
          </form>
        </div>
        {canDiscard ? (
          <MenuDestructiveRow>
            <form action={markDeadAction}>
              <input type="hidden" name="id" value={r.id} />
              <ConfirmSubmitButton
                message="Stop trying to send this message? It will not be tried again."
                confirmLabel="Stop trying"
                className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400"
              >
                Stop trying
              </ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        ) : null}
      </RowActionsMenu>
    );
  };

  const outboxHref = (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return qs ? `${COMMUNICATIONS_ROUTES.outbox}?${qs}` : COMMUNICATIONS_ROUTES.outbox;
  };
  const tabs = [
    { label: "All", key: "", count: totalCount },
    { label: "Sent", key: "SENT", count: byStatus.SENT ?? 0 },
    { label: "Waiting", key: "PENDING", count: byStatus.PENDING ?? 0 },
    { label: "Not sent", key: "FAILED", count: byStatus.FAILED ?? 0 },
    { label: "Gave up", key: "DEAD", count: byStatus.DEAD ?? 0 },
  ].map(({ label, key, count }) => ({
    key: key || "all",
    label,
    count,
    href: outboxHref({ ...(channel ? { channel } : {}), ...(q ? { q } : {}), ...(key ? { status: key } : {}) }),
    active: (status ?? "") === key,
    danger: key === "FAILED",
  }));
  const clearSearchHref = outboxHref({ ...(channel ? { channel } : {}), ...(status ? { status } : {}) });

  const messageKind = (r: (typeof rows)[number]) => `${CHANNEL_LABEL[r.channel] ?? plainCode(r.channel)}, ${plainCode(r.type).toLowerCase()}`;
  const deliveryWords = (value: string) => plainCode(value.toUpperCase());
  // Why it did not arrive: refused at once, or accepted and reported later.
  const problem = (r: (typeof rows)[number]) => {
    const notDelivered = r.providerDeliveryStatus?.toLowerCase() === "failed";
    const raw = r.lastError ?? (notDelivered ? r.providerDeliveryError ?? "Not delivered" : null);
    if (!raw) return null;
    const saved = r.lastError ? r.lastErrorCode?.replace(/^API_ERROR_/, "") : r.providerDeliveryErrorCode;
    return { raw, words: oneMessageWords(saved) ?? oneMessageWords(metaErrorCodeFromText(raw)) ?? raw };
  };
  const when = (r: (typeof rows)[number]) =>
    r.sentAt
      ? formatEATDateTime(r.sentAt)
      : r.nextAttemptAt && r.nextAttemptAt > new Date()
        ? <span className="text-amber-600 dark:text-amber-400">Next try {formatEATDateTime(r.nextAttemptAt)}</span>
        // Never sent: when it was last tried, else when it was queued (AJ3c).
        : formatEATDateTime(r.lastAttemptAt ?? r.createdAt);
  const retryForm = (className: string) => (
    <form action={retryNowAction}>
      <SubmitButton bare pendingLabel="Trying" className={className}>Try sending again</SubmitButton>
    </form>
  );

  return (
    <section className="space-y-4">
      <DocListToolbar
        action={COMMUNICATIONS_ROUTES.outbox}
        q={q}
        hidden={{ channel: channel ?? "", status: status ?? "" }}
        clearHref={clearSearchHref}
        label="Search messages"
        placeholder="Search by who it was sent to or what went wrong"
        phonePlaceholder="Search messages"
        tabs={tabs}
        primary={retryForm("btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold")}
        phonePrimary={retryForm("btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold")}
      />

      <DataTable stickyHeader
        rows={rows}
        getRowKey={(r) => r.id}
        empty={
          q || status || channel || type ? (
            <>No messages match. <Link href={COMMUNICATIONS_ROUTES.outbox} className="text-[var(--accent)] hover:underline">Show all messages</Link></>
          ) : (
            "No messages have been sent yet."
          )
        }
        renderMobileCard={(r) => (
          <div className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{r.to}</p>
                <span className="shrink-0"><StatusPill status={r.status} /></span>
              </div>
              <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                {messageKind(r)}
                {r.sentAt ? `, ${formatEATDateTime(r.sentAt)}` : ""}
              </p>
              {problem(r) ? (
                <p className="mt-0.5 line-clamp-4 text-[0.75rem] text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{problem(r)?.words}</p>
              ) : null}
            </div>
            <div className="shrink-0">{renderRowActions(r)}</div>
          </div>
        )}
        columns={[
          {
            key: "recipient",
            header: "Sent to",
            cell: (r) => (
              <div className="min-w-0">
                <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{r.to}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)] xl:hidden">{messageKind(r)}</p>
              </div>
            ),
          },
          {
            key: "message",
            header: "Message",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (r) => messageKind(r),
          },
          {
            key: "status",
            header: "Status",
            cell: (r) => <StatusPill status={r.status} />,
          },
          {
            key: "when",
            header: "When",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (r) => when(r) ?? "—",
          },
          {
            key: "result",
            header: "What happened",
            className: "max-w-[260px]",
            cell: (r) =>
              problem(r) ? (
                <span className="line-clamp-4 text-red-600 [overflow-wrap:anywhere] dark:text-red-400" title={`${r.lastErrorCode ? `[${r.lastErrorCode}] ` : ""}${problem(r)?.raw}`}>
                  {problem(r)?.words}
                </span>
              ) : r.providerDeliveryStatus ? (
                <span className={isGoodDelivery(r.providerDeliveryStatus) ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--ink-muted)]"}>
                  {deliveryWords(r.providerDeliveryStatus)}
                </span>
              ) : (
                <span className="text-[var(--ink-muted)]">—</span>
              ),
          },
        ]}
        actions={renderRowActions}
      />

      <TablePagination
        page={page}
        totalPages={totalPages}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        total={filteredTotal}
        unit="messages"
        hrefForPage={pageHref}
        pageSize={pageSize}
        hrefForSize={sizeHref}
      />
    </section>
  );
}
