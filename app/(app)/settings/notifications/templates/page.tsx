// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { JobStatus, OutboundMessageChannel, OutboundMessageType, Prisma } from "@prisma/client";

import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { prisma } from "@/lib/prisma";
import { extractTemplateVariables, keepVariableOrder } from "@/lib/notifications/templates";
import { OUTSOURCING_STATUSES, clientStatusWhatsAppEnabled } from "@/lib/notifications/client-messages";
import { SHORT_PICKUP_REMINDER_HOURS, shortUpdatesFor, statusUpdateKind } from "@/lib/notifications/short-updates";
import { UI_JOB_STATUSES, normalizeJobStatus, type JobStatus as LegacyJobStatus } from "@/lib/job-status";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { revalidateCommunicationsTemplates } from "@/lib/communications/revalidate";


import { SubmitButton } from "@/components/ui/SubmitButton";
import { recordAudit } from "@/lib/audit/record";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { FoldSection } from "@/components/shared/FoldSection";
import { plainCode } from "@/lib/ui/plain-words";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { phaseOfStatus } from "@/lib/trades/stage-moves";
import { staffStatusWords } from "@/lib/trades/status-words";
import { UI_TO_DB_STATUSES } from "@/lib/jobs/list-where";
import { templateName } from "@/lib/notifications/template-names";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatEATDate } from "@/lib/date-eat";
import { readFailed } from "@/lib/read-failed";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

// What the page says after a save. The words in the address stay as they are.
function savedWords(saved: string): string {
  if (saved === "template") return "Message saved";
  if (saved === "policy") return "Stage saved";
  if (saved === "deleted") return "Message deleted";
  return saved;
}

function supportsCommsTemplates() {
  return Boolean(Prisma.dmmf.datamodel.models.find((m) => m.name === "CommunicationTemplate"));
}

function safeJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

const templateSchema = z.object({
  id: z.string().optional(),
  key: z.string().min(2).max(80),
  channel: z.nativeEnum(OutboundMessageChannel),
  label: z.string().min(2).max(120),
  subject: z.string().max(160).optional(),
  body: z.string().min(8).max(4000),
  metaTemplateName: z.string().max(120).optional(),
  metaLanguageCode: z.string().max(20).optional(),
  isActive: z.enum(["on"]).optional(),
});

const policySchema = z.object({
  status: z.nativeEnum(JobStatus),
  dashboardEnabled: z.enum(["on"]).optional(),
  whatsappEnabled: z.enum(["on"]).optional(),
  emailEnabled: z.enum(["on"]).optional(),
  templateKey: z.string().max(80).optional(),
  nudge1Hours: z.string().optional(),
  nudge2Hours: z.string().optional(),
});

export default async function NotificationTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
  // A trade names each group by its own stages ("Panel work, Painting").
  const orgTrade = await loadOrgTrade(orgId);
  const phaseWords = staffStatusWords(orgTrade.template.key);
  const tradeStatusWords = (status: string): string | null => {
    if (!orgTrade.stages) return null;
    const statuses = UI_TO_DB_STATUSES[status as keyof typeof UI_TO_DB_STATUSES] ?? [];
    const names = orgTrade.stages.filter((st) => statuses.some((db) => phaseOfStatus(db) === st.phase)).map((st) => st.label);
    return names.length > 0 ? names.join(", ") : phaseWords[status as keyof typeof phaseWords] ?? null;
  };
  if (!["ADMIN", "OPS"].includes(user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const saved = params.saved ? String(params.saved) : "";
  const error = params.error ? String(params.error) : "";

  if (!supportsCommsTemplates()) {
    return (
      <section className={cardClass}>
        <p className={cardHead}>Message wording</p>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          Message wording needs the latest database update.
        </p>
      </section>
    );
  }

  // No default template seeding. Orgs define their own templates.

  async function createTemplate(formData: FormData) {
    "use server";
    const { user: actor, orgId: createOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!["ADMIN", "OPS"].includes(actor.role)) redirect("/dashboard");

    const parsed = templateSchema.safeParse({
      key: String(formData.get("key") ?? "").trim(),
      channel: String(formData.get("channel") ?? "WHATSAPP"),
      label: String(formData.get("label") ?? "").trim(),
      subject: String(formData.get("subject") ?? "").trim(),
      body: String(formData.get("body") ?? "").trim(),
      metaTemplateName: String(formData.get("metaTemplateName") ?? "").trim() || undefined,
      metaLanguageCode: String(formData.get("metaLanguageCode") ?? "").trim() || undefined,
      isActive: formData.get("isActive") ? "on" : undefined,
    });

    if (!parsed.success) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Invalid+template+input`);
    }

    const vars = extractTemplateVariables(`${parsed.data.subject ?? ""}\n${parsed.data.body}`);

    try {
      await prisma.communicationTemplate.create({
        data: {
          orgId: createOrgId,
          key: parsed.data.key,
          channel: parsed.data.channel,
          label: parsed.data.label,
          subject: parsed.data.subject ? parsed.data.subject : null,
          body: parsed.data.body,
          variables: vars.length ? JSON.stringify(vars) : null,
          metaTemplateName: parsed.data.metaTemplateName ?? null,
          metaLanguageCode: parsed.data.metaTemplateName ? (parsed.data.metaLanguageCode || "en") : null,
          isActive: Boolean(parsed.data.isActive),
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("Unique constraint") || msg.includes("P2002")) {
        redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Template+key+already+exists+for+that+channel`);
      }
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Failed+to+create+template`);
    }
    await recordAudit({ orgId: createOrgId, actorUserId: actor.id, entityType: "CommunicationTemplate", entityId: `${parsed.data.key}:${parsed.data.channel}`, action: "MESSAGE_TEMPLATE_CREATED", summary: `Message template ${parsed.data.label} created (${parsed.data.channel})` });

    revalidateCommunicationsTemplates();
    redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=template`);
  }

  async function updateTemplate(formData: FormData) {
    "use server";
    const { user: actor, orgId: updateOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!["ADMIN", "OPS"].includes(actor.role)) redirect("/dashboard");

    const parsed = templateSchema.safeParse({
      id: String(formData.get("id") ?? "").trim(),
      key: String(formData.get("key") ?? "").trim(),
      channel: String(formData.get("channel") ?? "WHATSAPP"),
      label: String(formData.get("label") ?? "").trim(),
      subject: String(formData.get("subject") ?? "").trim(),
      body: String(formData.get("body") ?? "").trim(),
      metaTemplateName: String(formData.get("metaTemplateName") ?? "").trim() || undefined,
      metaLanguageCode: String(formData.get("metaLanguageCode") ?? "").trim() || undefined,
      isActive: formData.get("isActive") ? "on" : undefined,
    });

    if (!parsed.success || !parsed.data.id) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Invalid+template+update`);
    }

    const metaName = parsed.data.metaTemplateName ?? null;
    const metaLang = metaName ? (parsed.data.metaLanguageCode || "en") : null;

    // Verify template belongs to this org
    const existing = await prisma.communicationTemplate.findFirst({
      where: { id: parsed.data.id, orgId: updateOrgId },
      select: { id: true, variables: true },
    }).catch(readFailed("(app)/settings/notifications/templates/page.tsx", null));
    if (!existing) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Template+not+found`);
    }
    const vars = keepVariableOrder(existing.variables, extractTemplateVariables(`${parsed.data.subject ?? ""}\n${parsed.data.body}`));

    let saved = false;
    try {
      await prisma.communicationTemplate.update({
        where: { id: parsed.data.id },
        data: {
          key: parsed.data.key,
          channel: parsed.data.channel,
          label: parsed.data.label,
          subject: parsed.data.subject ? parsed.data.subject : null,
          body: parsed.data.body,
          variables: vars.length ? JSON.stringify(vars) : null,
          metaTemplateName: metaName,
          metaLanguageCode: metaLang,
          isActive: Boolean(parsed.data.isActive),
        },
      });
      saved = true;
    } catch (e) {
      // There is no schema fallback: the meta columns arrive with the
      // migrations, so a "column does not exist" here means the database has
      // drifted and the error should surface, not be papered over by silently
      // dropping the meta fields.
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("Unique constraint") || msg.includes("P2002")) {
        redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Template+key+already+exists+for+that+channel`);
      }
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=${encodeURIComponent("Failed to update: " + msg.slice(0, 120))}`);
    }

    if (saved) {
      // What clients are sent is decided by these; the record says who
      // changed which one, not the wording.
      await recordAudit({ orgId: updateOrgId, actorUserId: actor.id, entityType: "CommunicationTemplate", entityId: parsed.data.id, action: "MESSAGE_TEMPLATE_UPDATED", summary: `Message template ${parsed.data.label} changed (${parsed.data.channel})`, after: { key: parsed.data.key, isActive: Boolean(parsed.data.isActive) } });
      revalidateCommunicationsTemplates();
      redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=template`);
    }
  }


  async function deleteTemplate(formData: FormData) {
    "use server";
    const { user: actor, orgId: deleteOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (actor.role !== "ADMIN") redirect("/dashboard");
    const id = String(formData.get("id") ?? "").trim();
    if (!id) redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Missing+template+id`);

    const doomed = await prisma.communicationTemplate.findFirst({ where: { id, orgId: deleteOrgId }, select: { label: true, key: true, channel: true } });
    const removed = await prisma.communicationTemplate.deleteMany({ where: { id, orgId: deleteOrgId } });
    if (removed.count > 0) {
      await recordAudit({ orgId: deleteOrgId, actorUserId: actor.id, entityType: "CommunicationTemplate", entityId: id, action: "MESSAGE_TEMPLATE_DELETED", summary: `Message template ${doomed?.label ?? id} deleted`, before: doomed });
    }
    revalidateCommunicationsTemplates();
    redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=deleted`);
  }

  async function deduplicateTemplates() {
    "use server";
    const { user: actor, orgId: dedupeOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (actor.role !== "ADMIN") redirect("/dashboard");

    const all = await prisma.communicationTemplate.findMany({
      where: { orgId: dedupeOrgId },
      orderBy: { updatedAt: "desc" },
      select: { id: true, key: true, channel: true },
    });

    const seen = new Set<string>();
    const toDelete: string[] = [];
    for (const t of all) {
      const k = `${t.key}::${t.channel}`;
      if (seen.has(k)) {
        toDelete.push(t.id);
      } else {
        seen.add(k);
      }
    }

    if (toDelete.length > 0) {
      await prisma.communicationTemplate.deleteMany({ where: { id: { in: toDelete }, orgId: dedupeOrgId } });
      await recordAudit({ orgId: dedupeOrgId, actorUserId: actor.id, entityType: "CommunicationTemplate", entityId: dedupeOrgId, action: "MESSAGE_TEMPLATES_DEDUPLICATED", summary: `${toDelete.length} duplicate message template${toDelete.length === 1 ? "" : "s"} removed` });
    }

    revalidateCommunicationsTemplates();
    redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=Removed+${toDelete.length}+duplicate${toDelete.length !== 1 ? "s" : ""}`);
  }

  async function upsertPolicy(formData: FormData) {
    "use server";
    const { user: actor, orgId: policyOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (!["ADMIN", "OPS"].includes(actor.role)) redirect("/dashboard");

    const parsed = policySchema.safeParse({
      status: String(formData.get("status") ?? "").trim(),
      dashboardEnabled: formData.get("dashboardEnabled") ? "on" : undefined,
      whatsappEnabled: formData.get("whatsappEnabled") ? "on" : undefined,
      emailEnabled: formData.get("emailEnabled") ? "on" : undefined,
      templateKey: String(formData.get("templateKey") ?? "").trim(),
      nudge1Hours: String(formData.get("nudge1Hours") ?? "").trim(),
      nudge2Hours: String(formData.get("nudge2Hours") ?? "").trim(),
    });

    if (!parsed.success) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Invalid+policy+input`);
    }

    const toIntOrNull = (value: string) => {
      const n = Number(value);
      if (!value) return null;
      return Number.isFinite(n) ? Math.max(0, Math.min(720, Math.floor(n))) : null;
    };

    const normalizedStatus = normalizeJobStatus(parsed.data.status as unknown as LegacyJobStatus) as unknown as JobStatus;

    await prisma.communicationPolicy.upsert({
      where: { status_orgId: { status: normalizedStatus, orgId: policyOrgId } },
      create: {
        orgId: policyOrgId,
        status: normalizedStatus,
        dashboardEnabled: Boolean(parsed.data.dashboardEnabled),
        whatsappEnabled: Boolean(parsed.data.whatsappEnabled),
        emailEnabled: Boolean(parsed.data.emailEnabled),
        templateKey: parsed.data.templateKey ? parsed.data.templateKey : null,
        nudge1Hours: toIntOrNull(parsed.data.nudge1Hours ?? ""),
        nudge2Hours: toIntOrNull(parsed.data.nudge2Hours ?? ""),
      },
      update: {
        dashboardEnabled: Boolean(parsed.data.dashboardEnabled),
        whatsappEnabled: Boolean(parsed.data.whatsappEnabled),
        emailEnabled: Boolean(parsed.data.emailEnabled),
        templateKey: parsed.data.templateKey ? parsed.data.templateKey : null,
        nudge1Hours: toIntOrNull(parsed.data.nudge1Hours ?? ""),
        nudge2Hours: toIntOrNull(parsed.data.nudge2Hours ?? ""),
      },
    });
    await recordAudit({
      orgId: policyOrgId,
      actorUserId: actor.id,
      entityType: "CommunicationPolicy",
      entityId: normalizedStatus,
      action: "MESSAGE_POLICY_CHANGED",
      summary: `Message policy for ${normalizedStatus} changed`,
      after: {
        dashboardEnabled: Boolean(parsed.data.dashboardEnabled),
        whatsappEnabled: Boolean(parsed.data.whatsappEnabled),
        emailEnabled: Boolean(parsed.data.emailEnabled),
        templateKey: parsed.data.templateKey || null,
      },
    });

    revalidateCommunicationsTemplates();
    redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=policy`);
  }

  let templates: Array<{
    id: string;
    key: string;
    channel: OutboundMessageChannel;
    label: string;
    subject: string | null;
    body: string;
    variables: string | null;
    metaTemplateName: string | null;
    metaLanguageCode: string | null;
    isActive: boolean;
    updatedAt: Date;
    /** A shared message clients get until the business writes its own. */
    builtIn?: boolean;
  }> = [];

  let policies: Array<{
    status: JobStatus;
    dashboardEnabled: boolean;
    whatsappEnabled: boolean;
    emailEnabled: boolean;
    templateKey: string | null;
    nudge1Hours: number | null;
    nudge2Hours: number | null;
  }> = [];

  try {
    templates = await prisma.communicationTemplate.findMany({
      where: { orgId },
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        key: true,
        channel: true,
        label: true,
        subject: true,
        body: true,
        variables: true,
        metaTemplateName: true,
        metaLanguageCode: true,
        isActive: true,
        updatedAt: true,
      },
    });
  } catch {
    // Production DB may not have the new meta columns yet — fall back without them.
    try {
      const rows = await prisma.communicationTemplate.findMany({
        where: { orgId },
        orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
        select: {
          id: true,
          key: true,
          channel: true,
          label: true,
          subject: true,
          body: true,
          variables: true,
          isActive: true,
          updatedAt: true,
        },
      });
      templates = rows.map((r) => ({ ...r, metaTemplateName: null, metaLanguageCode: null }));
    } catch {
      templates = [];
    }
  }

  // The shared messages clients get while the business has none of its own
  // for that purpose: listed, so what clients receive can be seen and
  // changed (design review AJ1b). Changing one saves the business's own copy.
  {
    const own = new Set(templates.map((t) => `${t.key}:${t.channel}`));
    const shared = await prisma.communicationTemplate.findMany({
      where: { orgId: null },
      orderBy: { key: "asc" },
      select: { id: true, key: true, channel: true, label: true, subject: true, body: true, variables: true, metaTemplateName: true, metaLanguageCode: true, isActive: true, updatedAt: true },
    }).catch(readFailed("(app)/settings/notifications/templates/page.tsx", []));
    templates = [...templates, ...shared.filter((t) => !own.has(`${t.key}:${t.channel}`)).map((t) => ({ ...t, builtIn: true }))];
  }

  try {
    policies = await prisma.communicationPolicy.findMany({
      where: { orgId },
      select: {
        status: true,
        dashboardEnabled: true,
        whatsappEnabled: true,
        emailEnabled: true,
        templateKey: true,
        nudge1Hours: true,
        nudge2Hours: true,
      },
    });
  } catch {
    policies = [];
  }

  const clientWhatsApp = await clientStatusWhatsAppEnabled(orgId);
  const shortUpdates = await shortUpdatesFor(orgId);
  const policyByStatus = new Map<string, (typeof policies)[number]>(
    policies.map((p) => [normalizeJobStatus(p.status as unknown as LegacyJobStatus), p])
  );
  const knownKeys = [...new Set(Object.values(OutboundMessageType).map(String))].sort();
  const templateKeys = [...new Set(templates.map((t) => t.key))].sort();

  // The admin clean-up action, in the Messages header. "Put my business name in every
  // message" went in 2026-12: the shared messages name the business (AJ1a).
  const topNav = user.role === "ADMIN" ? (
    <OverflowDangerAction
      label="Remove duplicates"
      action={deduplicateTemplates}
      confirm={{ title: "Remove duplicate messages?", description: "Where a message exists twice for the same way of sending, the older copy is deleted. This cannot be undone.", confirmLabel: "Remove duplicates" }}
    />
  ) : null;

  const channelWords = (channel: OutboundMessageChannel) => (channel === "WHATSAPP" ? "WhatsApp" : channel === "EMAIL" ? "Email" : plainCode(channel));
  const approvedWords = (t: (typeof templates)[number]) =>
    t.metaTemplateName ? t.metaTemplateName : t.channel === "WHATSAPP" ? "None" : "—";
  // A plain link, so the browser itself opens the form the address points at.
  const changeLink = (t: (typeof templates)[number]) => (
    <a href={`#edit-${t.id}`} className="btn-premium-secondary inline-flex rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">
      Change
    </a>
  );

  return (
    <section className="space-y-4">
      {saved ? (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">{savedWords(saved)}</div>
      ) : null}
      {error ? (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">{error}</div>
      ) : null}

      <div id="templates" className={cardClass}>
        <div className={`${cardHead} flex items-center justify-between gap-2`}>
          <span>Messages</span>
          {topNav}
        </div>
        <DataTable
          frameless
          rows={templates}
          getRowKey={(t) => t.id}
          empty="No messages yet. Add the first one below."
          actions={changeLink}
          renderMobileCard={(t) => (
            <div className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{t.label}</p>
                  <span className="shrink-0">{t.builtIn ? <StatusBadge tone="neutral">Built in</StatusBadge> : <StatusBadge tone={t.isActive ? "success" : "neutral"}>{t.isActive ? "In use" : "Not in use"}</StatusBadge>}</span>
                </div>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  {channelWords(t.channel)}, {templateName(t.key).toLowerCase()}
                </p>
              </div>
              <div className="shrink-0">{changeLink(t)}</div>
            </div>
          )}
          columns={[
            {
              key: "name",
              header: "Message",
              cell: (t) => (
                <div className="min-w-0">
                  <a href={`#edit-${t.id}`} className="font-semibold text-[var(--ink)] hover:underline [overflow-wrap:anywhere]">{t.label}</a>
                  <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{templateName(t.key)}</p>
                </div>
              ),
            },
            {
              key: "channel",
              header: "Sent by",
              className: "whitespace-nowrap text-[var(--ink)]",
              cell: (t) => channelWords(t.channel),
            },
            {
              key: "approved",
              header: "Approved WhatsApp template",
              headerClassName: "hidden xl:table-cell",
              className: "hidden text-[var(--ink-muted)] xl:table-cell [overflow-wrap:anywhere]",
              cell: (t) => approvedWords(t),
            },
            {
              key: "changed",
              header: "Last changed",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
              cell: (t) => (t.builtIn ? "—" : formatEATDate(t.updatedAt)),
            },
            {
              key: "state",
              header: "Status",
              cell: (t) => (t.builtIn ? <StatusBadge tone="neutral">Built in</StatusBadge> : <StatusBadge tone={t.isActive ? "success" : "neutral"}>{t.isActive ? "In use" : "Not in use"}</StatusBadge>),
            },
          ]}
        />
      </div>

      {/* One form for each message. Each stays closed until its Change link is
          pressed, which puts its address after the # and so shows it. */}
      {templates.map((t) => {
        const vars = safeJsonArray(t.variables);
        const fid = (name: string) => `tpl-${t.id}-${name}`;
        return (
          <div key={t.id} id={`edit-${t.id}`} className={`${cardClass} hidden scroll-mt-4 target:block`}>
            <div className={`${cardHead} flex flex-wrap items-center justify-between gap-2`}>
              <span className="min-w-0 [overflow-wrap:anywhere]">Change message: {t.label}</span>
              {t.builtIn ? <span className="text-[0.75rem] font-normal text-[var(--ink-muted)]">Saved as your own copy</span> : null}
              <a href="#templates" className="text-[0.8125rem] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]">Close</a>
            </div>
            <div className="space-y-3 px-4 py-3">
              <form action={t.builtIn ? createTemplate : updateTemplate} className="space-y-3">
                {t.builtIn ? null : <input type="hidden" name="id" value={t.id} />}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={fid("label")} className={labelClass}>Name <span className="text-red-500">*</span></label>
                    <input id={fid("label")} name="label" required defaultValue={t.label} className={field} />
                  </div>
                  <div>
                    <label htmlFor={fid("key")} className={labelClass}>What it is sent for <span className="text-red-500">*</span></label>
                    <input id={fid("key")} name="key" required defaultValue={t.key} className={field} />
                  </div>
                  <div>
                    <label htmlFor={fid("channel")} className={labelClass}>Sent by</label>
                    <select id={fid("channel")} name="channel" defaultValue={t.channel} className={field}>
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="EMAIL">Email</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={fid("subject")} className={labelClass}>Email subject (emails only)</label>
                    <input id={fid("subject")} name="subject" defaultValue={t.subject ?? ""} className={field} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={fid("body")} className={labelClass}>Message <span className="text-red-500">*</span></label>
                    <textarea id={fid("body")} name="body" required defaultValue={t.body} className={`${field} min-h-[140px]`} />
                    {vars.length > 0 ? (
                      <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                        Blanks filled in for each client:{" "}
                        {vars.map((v, i) => (
                          <span key={v}>{i > 0 ? ", " : ""}<span className="mono text-[var(--ink)]">{`{{${i + 1}}}`}</span> is {v}</span>
                        ))}
                      </p>
                    ) : (
                      <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">This message has no blanks to fill in.</p>
                    )}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name="isActive" defaultChecked={t.isActive} className="h-4 w-4 accent-[var(--accent)]" />
                  In use
                </label>

                {t.channel === "WHATSAPP" ? (
                  <div className="space-y-2 border-t border-[var(--line)] pt-3">
                    {vars.length > 0 ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">The blanks above fill <span className="mono">{"{{1}}"}</span>, <span className="mono">{"{{2}}"}</span> and so on, in that order.</p> : null}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
                      <div>
                        <label htmlFor={fid("meta")} className={labelClass}>Approved WhatsApp template name (optional)</label>
                        <input id={fid("meta")} name="metaTemplateName" defaultValue={t.metaTemplateName ?? ""} className={field} />
                      </div>
                      <div>
                        <label htmlFor={fid("lang")} className={labelClass}>Language code</label>
                        <input id={fid("lang")} name="metaLanguageCode" defaultValue={t.metaLanguageCode ?? "en"} className={field} />
                      </div>
                    </div>
                    {t.metaTemplateName ? (
                      <p className="text-[0.75rem] text-emerald-700 [overflow-wrap:anywhere] dark:text-emerald-400">
                        Using the approved template <span className="mono">{t.metaTemplateName}</span>, language {t.metaLanguageCode ?? "en"}.
                      </p>
                    ) : (
                      <p className="text-[0.75rem] text-[var(--ink-muted)]">Not set: only reaches a client who wrote in the last 24 hours.</p>
                    )}
                  </div>
                ) : null}

                <SubmitButton pendingLabel="Saving">Save message</SubmitButton>
              </form>

              {user.role === "ADMIN" && !t.builtIn ? (
                <form action={deleteTemplate} className="border-t border-[var(--line)] pt-3">
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton bare pendingLabel="Deleting" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400">Delete this message</SubmitButton>
                </form>
              ) : null}
            </div>
          </div>
        );
      })}

      <details className={`${cardClass} group`}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] [&::-webkit-details-marker]:hidden">
          New message
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)] transition-transform group-open:rotate-90">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </summary>
        <form action={createTemplate} className="space-y-3 border-t border-[var(--line)] px-4 py-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="new-template-label" className={labelClass}>Name <span className="text-red-500">*</span></label>
              <input id="new-template-label" aria-label="Label" name="label" required className={field} />
            </div>
            <div>
              <label htmlFor="new-template-key" className={labelClass}>What it is sent for <span className="text-red-500">*</span></label>
              <input id="new-template-key" aria-label="Template key" name="key" required list="template-keys" className={field} />
              <datalist id="template-keys">
                {knownKeys.map((k) => <option key={k} value={k} />)}
              </datalist>
              <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Pick from the list as you type.</p>
            </div>
            <div>
              <label htmlFor="new-template-channel" className={labelClass}>Sent by</label>
              <select id="new-template-channel" name="channel" aria-label="Channel" defaultValue="WHATSAPP" className={field}>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="EMAIL">Email</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-template-subject" className={labelClass}>Email subject (emails only)</label>
              <input id="new-template-subject" aria-label="Email subject" name="subject" className={field} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-template-body" className={labelClass}>Message <span className="text-red-500">*</span></label>
              <textarea id="new-template-body" aria-label="Message body" name="body" required className={`${field} min-h-[140px]`} />
              <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                <span className="mono text-[var(--ink)]">{"{customerName}"}</span> and <span className="mono text-[var(--ink)]">{"{companyName}"}</span> work in every message. Job messages add <span className="mono text-[var(--ink)]">{"{jobNumber}"}</span>; stage updates add{" "}
                <span className="mono text-[var(--ink)]">{"{newStatusLabel}"}</span>, <span className="mono text-[var(--ink)]">{"{complaintUrl}"}</span> and <span className="mono text-[var(--ink)]">{"{ratingUrl}"}</span>.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
            <input type="checkbox" name="isActive" defaultChecked className="h-4 w-4 accent-[var(--accent)]" />
            In use
          </label>

          <details>
            <summary className="cursor-pointer text-[0.8125rem] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]">More: approved WhatsApp template</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
              <div>
                <label htmlFor="new-template-meta" className={labelClass}>Approved WhatsApp template name (optional)</label>
                <input id="new-template-meta" aria-label="Meta template name" name="metaTemplateName" className={field} />
              </div>
              <div>
                <label htmlFor="new-template-lang" className={labelClass}>Language code</label>
                <input id="new-template-lang" aria-label="Language" name="metaLanguageCode" defaultValue="en" className={field} />
              </div>
            </div>
          </details>

          <SubmitButton pendingLabel="Adding">Add message</SubmitButton>
        </form>
      </details>

      <FoldSection id="policies" title="When to message customers" hint="for each job stage">
        <div className={cardClass}>
          <p className={cardHead}>When to message customers</p>
          {shortUpdates ? (
            <p className="border-b border-[var(--line)] px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
              Clients get only what they need. Choose those messages in <Link href={COMMUNICATIONS_ROUTES.whatsapp} className="text-[var(--accent)] hover:underline">WhatsApp settings</Link>; of the choices below, only the hours of the first reminder still count.
            </p>
          ) : null}
          {UI_JOB_STATUSES.map((status, si) => {
            const p = policyByStatus.get(status) ?? {
              status: status as unknown as JobStatus,
              dashboardEnabled: true,
              whatsappEnabled: false,
              emailEnabled: false,
              templateKey: null,
              nudge1Hours: null,
              nudge2Hours: null,
            };

            const statusWords = tradeStatusWords(status) ?? (status === "REFERRED" ? "Sent to another technician" : plainCode(status));
            // What the client gets, as notifyStatusChange sends it: the WhatsApp
            // update goes out whenever client updates are on (Settings >
            // WhatsApp), ticked here or not; the tick only picks the message.
            // Nothing goes while the repair is outsourced (AJ1d).
            const outsourced = OUTSOURCING_STATUSES.has(status as unknown as JobStatus);
            // Where only what a client needs is sent, the stage decides by itself.
            const kind = statusUpdateKind("READY_FOR_PICKUP", status as unknown as JobStatus);
            const clientGets = outsourced ? [] : shortUpdates ? [clientWhatsApp && kind && shortUpdates[kind] ? "WhatsApp" : null].filter(Boolean) : [
              clientWhatsApp ? `WhatsApp${p.whatsappEnabled && p.templateKey ? ` ("${templateName(p.templateKey)}")` : ""}` : null,
              p.emailEnabled ? "email" : null,
            ].filter(Boolean);
            const reminderHours = !shortUpdates
              ? p.nudge1Hours
              : status === "READY_FOR_PICKUP" && clientWhatsApp && shortUpdates.pickupReminder ? p.nudge1Hours ?? SHORT_PICKUP_REMINDER_HOURS : null;
            const summary = [
              `Client: ${clientGets.length > 0 ? clientGets.join(", ") : "nothing"}`,
              p.dashboardEnabled ? "staff dashboard" : null,
              reminderHours ? `reminder after ${reminderHours} hours` : null,
            ].filter(Boolean).join(" · ");
            const pid = (name: string) => `policy-${status}-${name}`;

            return (
              <details key={status} className={`group ${si > 0 ? "border-t border-[var(--line)]" : ""}`}>
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{statusWords}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{summary}</span>
                  </span>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)] transition-transform group-open:rotate-90">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </summary>
                <form action={upsertPolicy} className="space-y-3 border-t border-[var(--line)] px-4 py-3">
                  <input type="hidden" name="status" value={status} />
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                      <input type="checkbox" name="dashboardEnabled" defaultChecked={p.dashboardEnabled} className="h-4 w-4 accent-[var(--accent)]" />
                      Show on the dashboard
                    </label>
                    <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                      <input type="checkbox" name="whatsappEnabled" defaultChecked={p.whatsappEnabled} className="h-4 w-4 accent-[var(--accent)]" />
                      Use the chosen message on WhatsApp
                    </label>
                    <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                      <input type="checkbox" name="emailEnabled" defaultChecked={p.emailEnabled} className="h-4 w-4 accent-[var(--accent)]" />
                      Send by email
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor={pid("template")} className={labelClass}>Message to send</label>
                      <select id={pid("template")} name="templateKey" aria-label={`Message template for ${status.replaceAll("_", " ").toLowerCase()}`} defaultValue={p.templateKey ?? ""} className={field}>
                        <option value="">No message chosen</option>
                        {templateKeys.map((k) => (
                          <option key={k} value={k}>{templateName(k)}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={pid("nudge1")} className={labelClass}>Remind after this many hours</label>
                      <input id={pid("nudge1")} name="nudge1Hours" defaultValue={p.nudge1Hours ?? ""} inputMode="numeric" className={`${field} tabular-nums`} />
                    </div>
                    <div>
                      <label htmlFor={pid("nudge2")} className={labelClass}>Remind again after this many hours</label>
                      <input id={pid("nudge2")} name="nudge2Hours" defaultValue={p.nudge2Hours ?? ""} inputMode="numeric" className={`${field} tabular-nums`} />
                    </div>
                  </div>
                  <SubmitButton pendingLabel="Saving">Save this stage</SubmitButton>
                </form>
              </details>
            );
          })}
        </div>
      </FoldSection>
    </section>
  );
}
