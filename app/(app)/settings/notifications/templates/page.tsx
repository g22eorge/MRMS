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
import { extractTemplateVariables } from "@/lib/notifications/templates";
import { UI_JOB_STATUSES, normalizeJobStatus, type JobStatus as LegacyJobStatus } from "@/lib/job-status";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { revalidateCommunicationsTemplates } from "@/lib/communications/revalidate";


import { SubmitButton } from "@/components/ui/SubmitButton";
import { recordAudit } from "@/lib/audit/record";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { FoldSection } from "@/components/shared/FoldSection";
import { plainCode } from "@/lib/ui/plain-words";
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
  if (!["ADMIN", "OPS"].includes(user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const saved = params.saved ? String(params.saved) : "";
  const error = params.error ? String(params.error) : "";

  async function bulkReplaceBrandName() {
    "use server";

    const { user: actor, orgId: replaceOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    if (actor.role !== "ADMIN") redirect("/dashboard");

    const branding = await prisma.documentBrandingSettings
      .findFirst({ where: { orgId: replaceOrgId }, select: { companyName: true } })
      .catch(() => null);
    const companyName = (branding?.companyName ?? "").trim();
    if (!companyName) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Set+company+name+first+in+Settings+%E2%86%92+Branding`);
    }

    const rows = await prisma.communicationTemplate.findMany({
      where: {
        orgId: replaceOrgId,
        OR: [
          { body: { contains: "Eagle Info Solutions" , mode: "insensitive" as const} },
          { body: { contains: "Your Repair Team" , mode: "insensitive" as const} },
          { subject: { contains: "Eagle Info Solutions" , mode: "insensitive" as const} },
          { subject: { contains: "Your Repair Team" , mode: "insensitive" as const} },
        ],
      },
      select: { id: true, body: true, subject: true },
    });

    let updated = 0;
    for (const t of rows) {
      const nextBody = t.body
        .replaceAll("Eagle Info Solutions", companyName)
        .replaceAll("Your Repair Team", companyName);
      const nextSubject = t.subject
        ? t.subject
            .replaceAll("Eagle Info Solutions", companyName)
            .replaceAll("Your Repair Team", companyName)
        : null;
      if (nextBody === t.body && nextSubject === t.subject) continue;
      await prisma.communicationTemplate.update({
        where: { id: t.id },
        data: { body: nextBody, subject: nextSubject },
      });
      updated += 1;
    }
    if (updated > 0) {
      await recordAudit({ orgId: replaceOrgId, actorUserId: actor.id, entityType: "CommunicationTemplate", entityId: replaceOrgId, action: "MESSAGE_TEMPLATES_REBRANDED", summary: `Business name written into ${updated} message template${updated === 1 ? "" : "s"}` });
    }

    revalidateCommunicationsTemplates();
    redirect(`${COMMUNICATIONS_ROUTES.templates}?saved=${encodeURIComponent(`brand+replaced+(${updated})`)}`);
  }

  if (!supportsCommsTemplates()) {
    return (
      <section className="dc-card px-3 py-2.5">
        <p className="text-[0.8125rem] font-bold text-[var(--ink)]">Templates</p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Templates need the latest database update.
        </p>
      </section>
    );
  }

  // Top nav — Outbox/WhatsApp live in the Communications tab pills, so only the
  // personal-preferences shortcut + the admin brand action remain here.
  const topNav = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Link
        href={COMMUNICATIONS_ROUTES.preferences}
        className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
      >
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        My notification preferences
      </Link>
      {user.role === "ADMIN" ? (
        <form action={bulkReplaceBrandName}>
          <SubmitButton bare className="inline-flex h-9 items-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"

 title='Replace "Eagle Info Solutions"/"Your Repair Team" with your company name'>
            Replace brand name
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );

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

    const vars = extractTemplateVariables(`${parsed.data.subject ?? ""}\n${parsed.data.body}`);
    const metaName = parsed.data.metaTemplateName ?? null;
    const metaLang = metaName ? (parsed.data.metaLanguageCode || "en") : null;

    // Verify template belongs to this org
    const existing = await prisma.communicationTemplate.findFirst({
      where: { id: parsed.data.id, orgId: updateOrgId },
      select: { id: true },
    }).catch(() => null);
    if (!existing) {
      redirect(`${COMMUNICATIONS_ROUTES.templates}?error=Template+not+found`);
    }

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

  const policyByStatus = new Map<string, (typeof policies)[number]>(
    policies.map((p) => [normalizeJobStatus(p.status as unknown as LegacyJobStatus), p])
  );
  const knownKeys = [...new Set(Object.values(OutboundMessageType).map(String))].sort();
  const templateKeys = [...new Set(templates.map((t) => t.key))].sort();

  return (
    <div className="space-y-4">
      {topNav}
      {/* Intro + admin maintenance */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Use{" "}
          <code className="rounded bg-[var(--panel-strong)] px-1 py-0.5 mono text-[0.75rem] text-[var(--ink)]">{"{customerName}"}</code>{" "}
          and{" "}
          <code className="rounded bg-[var(--panel-strong)] px-1 py-0.5 mono text-[0.75rem] text-[var(--ink)]">{"{jobNumber}"}</code>{" "}
          as placeholders.
        </p>
        {user.role === "ADMIN" ? (
          <OverflowDangerAction
            label="Remove duplicates"
            action={deduplicateTemplates}
            confirm={{ title: "Remove duplicate templates?", description: "Where a template exists twice for the same channel, the older copy is deleted. This cannot be undone.", confirmLabel: "Remove duplicates" }}
          />
        ) : null}
      </div>

      {saved ? (
        <div className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">Saved: {saved}</div>
      ) : null}
      {error ? (
        <div className="rounded-lg bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">{error}</div>
      ) : null}

      <details className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-[0.8125rem] font-semibold text-[var(--ink)]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-[var(--accent)]" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          New template
        </summary>
        <form action={createTemplate} className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-6">
          <div className="xl:col-span-2">
            <input aria-label="Template key"
              name="key"
              required
              placeholder="Template key (e.g. JOB_CREATED)"
              list="template-keys"
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
            />
            <datalist id="template-keys">
              {knownKeys.map((k) => <option key={k} value={k} />)}
            </datalist>
          </div>
          <select name="channel" aria-label="Channel" defaultValue="WHATSAPP" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14">
            <option value="WHATSAPP">WhatsApp</option>
            <option value="EMAIL">Email</option>
          </select>
          <input aria-label="Label"
            name="label"
            required
            placeholder="Label"
            className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
          />
          <input aria-label="Email subject"
            name="subject"
            placeholder="Email subject (optional)"
            className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 xl:col-span-2"
          />
          <label className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink-muted)]">
            <input type="checkbox" name="isActive" defaultChecked className="h-4 w-4 rounded border border-[var(--line)]" />
            Active
          </label>
          <textarea aria-label="Message body"
            name="body"
            required
            placeholder="Message body. Use placeholders like {customerName}"
            className="min-h-[120px] rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 md:col-span-2 xl:col-span-6"
          />
          <input aria-label="Meta template name"
            name="metaTemplateName"
            placeholder="Meta template name (e.g. job_created)"
            className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] mono outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 md:col-span-1 xl:col-span-3"
          />
          <input aria-label="Language"
            name="metaLanguageCode"
            placeholder="Language (e.g. en)"
            defaultValue="en"
            className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] mono outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 md:col-span-1 xl:col-span-2"
          />
          <SubmitButton bare className="btn-premium rounded-lg px-3 py-2 text-sm text-white md:col-span-2 xl:col-span-1">Create</SubmitButton>
        </form>
      </details>

      <section>
        <p className="mb-2 px-1 text-[0.6875rem] font-semibold text-[var(--ink-muted)]/70">Message templates</p>
        {templates.length === 0 ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-6 py-12 text-center text-sm text-[var(--ink-muted)]">No templates yet.</div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
            {templates.map((t, ti) => {
              const vars = safeJsonArray(t.variables);
              return (
                <details key={t.id} className={`group/details ${ti > 0 ? "border-t border-[var(--line)]/50" : ""}`} open={false}>
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 transition-colors hover:bg-[var(--panel-strong)]/40">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${t.isActive ? "bg-emerald-500" : "bg-[var(--ink-muted)]/40"}`} title={t.isActive ? "Active" : "Inactive"} />
                    <span className="mono text-[0.8125rem] font-medium text-[var(--ink)]">{t.key}</span>
                    <span className="text-[0.75rem] text-[var(--ink-muted)]">{t.channel === "WHATSAPP" ? "WhatsApp" : "Email"}</span>
                    <span className="truncate text-[0.8125rem] text-[var(--ink-muted)]">{t.label}</span>
                    {t.metaTemplateName ? (
                      <span className="hidden shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 mono text-[0.6875rem] text-emerald-600 dark:text-emerald-400 sm:inline">meta ✓</span>
                    ) : t.channel === "WHATSAPP" ? (
                      <span className="hidden shrink-0 rounded-full bg-amber-500/12 px-2 py-0.5 text-[0.6875rem] font-semibold text-amber-600 dark:text-amber-400 sm:inline">no meta</span>
                    ) : null}
                    <svg aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform group-open/details:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                  </summary>
                  <div className="px-4 pb-4">

                  {vars.length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Variables:</span>
                      {vars.map((v, i) => (
                        <span key={v} className="flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--panel)] px-2 py-0.5 text-[0.8125rem] mono">
                          <span className="text-[var(--accent)] font-bold">{`{{${i + 1}}}`}</span>
                          <span className="text-[var(--ink-muted)]">=</span>
                          <span className="text-[var(--ink)]">{v}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">No variables detected.</p>
                  )}

                  <form action={updateTemplate} className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-6">
                    <input type="hidden" name="id" value={t.id} />
                    <div className="xl:col-span-2">
                      <input
                        name="key"
                        required
                        defaultValue={t.key}
                        className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
                      />
                    </div>
                    <select name="channel" aria-label="Channel" defaultValue={t.channel} className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14">
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="EMAIL">Email</option>
                    </select>
                    <input
                      name="label"
                      required
                      defaultValue={t.label}
                      className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
                    />
                    <input
                      name="subject"
                      defaultValue={t.subject ?? ""}
                      placeholder="Email subject"
                      className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 xl:col-span-2"
                    />
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink-muted)]">
                      <input type="checkbox" name="isActive" defaultChecked={t.isActive} className="h-4 w-4 rounded border border-[var(--line)]" />
                      Active
                    </label>
                    <textarea
                      name="body"
                      required
                      defaultValue={t.body}
                      className="min-h-[120px] rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14 md:col-span-2 xl:col-span-6"
                    />
                    {t.channel === "WHATSAPP" ? (
                      <div className="rounded-lg border border-[var(--accent)]/20 bg-[var(--accent)]/5 p-3 md:col-span-2 xl:col-span-6">
                        <p className="mb-2 text-[0.75rem] font-bold text-[var(--accent)]/80">
                          Meta Approved Template (optional)
                        </p>
                        <p className="mb-2 text-[0.8125rem] text-[var(--ink-muted)]">
                          Once your template is approved in Meta Business Manager, enter its name here.
                          Variables in the <code className="mono">variables</code> array above map positionally to{" "}
                          <code className="mono">{"{{1}}"}</code>,{" "}
                          <code className="mono">{"{{2}}"}</code>… in the approved template body.
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            name="metaTemplateName"
                            defaultValue={t.metaTemplateName ?? ""}
                            placeholder="Template name (e.g. repair_status_update)"
                            className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] mono outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
                          />
                          <input
                            name="metaLanguageCode"
                            defaultValue={t.metaLanguageCode ?? "en"}
                            placeholder="Language code (e.g. en)"
                            className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] mono outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
                          />
                        </div>
                        {t.metaTemplateName ? (
                          <p className="mt-1.5 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-emerald-600">
                            <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                            Using template: <span className="mono">{t.metaTemplateName}</span> · lang: {t.metaLanguageCode ?? "en"}
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[0.8125rem] text-[var(--ink-muted)]">
                            Not set. Messages send as plain text, within the 24-hour window only.
                          </p>
                        )}
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2 xl:col-span-6">
                      <SubmitButton bare className="btn-premium rounded-lg px-3 py-2 text-sm text-white">Save</SubmitButton>
                    </div>
                  </form>

                    {user.role === "ADMIN" ? (
                      <form action={deleteTemplate} className="mt-2">
                        <input type="hidden" name="id" value={t.id} />
                        <SubmitButton bare className="rounded-lg px-3 py-2 text-[0.8125rem] font-medium text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400">Delete template</SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>

      <FoldSection id="policies" title="When to message customers" hint="per status">
      <section>
        <p className="mb-1 px-1 text-[0.6875rem] font-semibold text-[var(--ink-muted)]/70">When to message customers</p>
        <p className="mb-2 px-1 text-[0.75rem] text-[var(--ink-muted)]">
          Open a stage to choose where its update shows, which message is sent, and when to remind. The message is used for both WhatsApp and email.
        </p>

        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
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

            const statusWords = status === "REFERRED" ? "Sent to another technician" : plainCode(status);
            const places = [p.dashboardEnabled ? "Dashboard" : null, p.whatsappEnabled ? "WhatsApp" : null, p.emailEnabled ? "Email" : null].filter(Boolean);
            const summary = [
              places.length > 0 ? places.join(", ") : "No update sent",
              p.templateKey ? `message "${p.templateKey}"` : null,
              p.nudge1Hours ? `reminder after ${p.nudge1Hours} hours` : null,
            ].filter(Boolean).join(" · ");

            return (
              <details key={status} className={`group ${si > 0 ? "border-t border-[var(--line)]/50" : ""}`}>
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[var(--ink)]">{statusWords}</span>
                    <span className="block text-[0.8125rem] text-[var(--ink-muted)]">{summary}</span>
                  </span>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)] transition-transform group-open:rotate-90">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </summary>
              <form action={upsertPolicy} className="grid items-center gap-3 border-t border-[var(--line)]/50 bg-[var(--panel-strong)]/40 p-4 md:grid-cols-[auto_auto_auto_1fr_150px_150px_auto]">
                <input type="hidden" name="status" value={status} />
                <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
                  <input type="checkbox" name="dashboardEnabled" defaultChecked={p.dashboardEnabled} className="h-4 w-4 rounded border border-[var(--line)]" />
                  Dashboard
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
                  <input type="checkbox" name="whatsappEnabled" defaultChecked={p.whatsappEnabled} className="h-4 w-4 rounded border border-[var(--line)]" />
                  WhatsApp
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
                  <input type="checkbox" name="emailEnabled" defaultChecked={p.emailEnabled} className="h-4 w-4 rounded border border-[var(--line)]" />
                  Email
                </label>
                <select name="templateKey" aria-label={`Message template for ${status.replaceAll("_", " ").toLowerCase()}`} defaultValue={p.templateKey ?? ""} className="min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50">
                  <option value="">No message chosen</option>
                  {templateKeys.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
                <input
                  name="nudge1Hours"
                  defaultValue={p.nudge1Hours ?? ""}
                  placeholder="Remind after (hours)"
                  title="Send a reminder this many hours later"
                  inputMode="numeric"
                  className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50"
                />
                <input
                  name="nudge2Hours"
                  defaultValue={p.nudge2Hours ?? ""}
                  placeholder="Again after (hours)"
                  title="Send a second reminder this many hours later"
                  inputMode="numeric"
                  className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50"
                />
                <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-sm">Save</SubmitButton>
              </form>
              </details>
            );
          })}
        </div>
      </section>
      </FoldSection>
    </div>
  );
}
