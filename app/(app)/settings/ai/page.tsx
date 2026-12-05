// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ensureDefaultAiKnowledge } from "@/lib/ai-knowledge";
import { createTextEmbedding } from "@/lib/ai-governance";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";
import { isPlatformAdminEmail } from "@/lib/platform-admin";
import { prisma } from "@/lib/prisma";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
import { recordAudit } from "@/lib/audit/record";
import { formatEATDateTime } from "@/lib/date-eat";
import { plainCode } from "@/lib/ui/plain-words";
import { FoldSection } from "@/components/shared/FoldSection";
async function createArticleAction(formData: FormData) {
  "use server";
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageUsers(user)) redirect("/dashboard");

  const title = String(formData.get("title") ?? "").trim();
  const moduleName = String(formData.get("module") ?? "GENERAL").trim().toUpperCase();
  const content = String(formData.get("content") ?? "").trim();
  const scope = String(formData.get("scope") ?? "org");

  if (!title || !content) {
    redirect(`/settings/ai?error=${encodeURIComponent("An article needs a title and some content.")}`);
  }

  // "Global" articles (orgId: null) are served into the AI prompt of EVERY
  // tenant, so a tenant admin picking that scope could publish content to all
  // other customers' assistants — a cross-tenant content-poisoning primitive.
  // Only the platform operator may write global knowledge.
  const allowGlobal = isPlatformAdminEmail(user.email);
  const articleOrgId = scope === "global" && allowGlobal ? null : orgId;

  await prisma.aiKnowledgeArticle.create({
    data: { title, module: moduleName, content, orgId: articleOrgId, embeddingJson: JSON.stringify(createTextEmbedding(`${title} ${moduleName} ${content}`)) },
  });
  await recordAudit({ orgId, actorUserId: user.id, entityType: "AiKnowledgeArticle", entityId: moduleName, action: "AI_ARTICLE_ADDED", summary: `AI knowledge article added: ${title}${articleOrgId === null ? " (all organisations)" : ""}` });
  revalidatePath("/settings/ai");
}

async function saveSettingsAction(formData: FormData) {
  "use server";
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageUsers(user)) redirect("/dashboard");

  const settings = {
    aiEnabled: formData.get("aiEnabled") === "on",
    guideEnabled: formData.get("guideEnabled") === "on",
    insightsEnabled: formData.get("insightsEnabled") === "on",
    allowOrgKnowledge: formData.get("allowOrgKnowledge") === "on",
    allowPromptLogging: formData.get("allowPromptLogging") === "on",
    model: String(formData.get("model") ?? "").trim() || null,
  };
  const before = await prisma.aiOrgSettings.findUnique({
    where: { orgId },
    select: { aiEnabled: true, guideEnabled: true, insightsEnabled: true, allowOrgKnowledge: true, allowPromptLogging: true, model: true },
  });
  await prisma.aiOrgSettings.upsert({ where: { orgId }, update: settings, create: { orgId, ...settings } });
  // Whether AI runs, and whether prompts are kept, are decisions about the
  // organisation's data: who changed them and from what is on the record.
  await recordAudit({ orgId, actorUserId: user.id, entityType: "AiOrgSettings", entityId: orgId, action: "AI_SETTINGS_CHANGED", summary: "AI settings changed", before, after: settings });
  revalidatePath("/settings/ai");
  redirect(flash("/settings/ai?saved=1", "Settings saved"));
}

async function toggleArticleAction(formData: FormData) {
  "use server";
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageUsers(user)) redirect("/dashboard");

  const id = String(formData.get("id") ?? "");
  const isActive = String(formData.get("isActive") ?? "") === "true";
  if (!id) return;

  // Matching { orgId: null } let any tenant admin disable the shared global
  // articles for everyone. Only the platform operator can touch those.
  await prisma.aiKnowledgeArticle.updateMany({
    where: isPlatformAdminEmail(user.email) ? { id, OR: [{ orgId }, { orgId: null }] } : { id, orgId },
    data: { isActive: !isActive },
  });
  revalidatePath("/settings/ai");
}

export default async function AiSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const { user, orgId } = await requireOrgSession();
  const params = await searchParams;
  const saved = params.saved === "1";
  if (!can.manageUsers(user)) redirect("/dashboard");

  await ensureDefaultAiKnowledge();

  const [articles, feedback, promptLogs, settings] = await Promise.all([
    prisma.aiKnowledgeArticle.findMany({
      where: { OR: [{ orgId }, { orgId: null }] },
      orderBy: [{ orgId: "desc" }, { updatedAt: "desc" }],
      take: 80,
    }).catch(() => []),
    prisma.aiFeedback.findMany({
      where: { OR: [{ orgId }, { orgId: null }] },
      orderBy: { createdAt: "desc" },
      take: 40,
    }).catch(() => []),
    prisma.aiPromptLog.findMany({
      where: { orgId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }).catch(() => []),
    prisma.aiOrgSettings.upsert({ where: { orgId }, update: {}, create: { orgId } }).catch(() => null),
  ]);

  const helpful = feedback.filter((item) => item.rating === "HELPFUL").length;
  const notHelpful = feedback.filter((item) => item.rating === "NOT_HELPFUL").length;

  return (
    <section className="space-y-4">
      <FormErrorBanner message={params.error} />
      <div className="dc-card overflow-hidden px-4 py-3">
        <p className="text-[0.8125rem] font-bold text-[var(--ink)]">AI Knowledge &amp; Feedback</p>
        <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">
          Add help articles and review feedback for the AI guide.
        </p>
      </div>

      {saved && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-emerald-600" aria-hidden><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>
          <p className="text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">AI settings saved.</p>
        </div>
      )}

      <form action={saveSettingsAction} className="dc-card px-3 py-2.5">
        <p className="text-sm font-bold text-[var(--ink)]">AI Governance</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {[
            ["aiEnabled", "Enable AI"],
            ["guideEnabled", "Enable AI Guide"],
            ["insightsEnabled", "Enable AI Insights"],
            ["allowOrgKnowledge", "Use workspace articles"],
            ["allowPromptLogging", "Log redacted prompts"],
          ].map(([name, label]) => (
            <label key={name} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)]">
              <input type="checkbox" name={name} defaultChecked={settings ? Boolean(settings[name as keyof typeof settings]) : true} />
              {label}
            </label>
          ))}
          <input aria-label="Model override" name="model" defaultValue={settings?.model ?? ""} placeholder="Model override, e.g. gemini-1.5-flash" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none md:col-span-2" />
          <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-sm">Save AI Settings</SubmitButton>
        </div>
      </form>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="dc-card px-3 py-2.5"><p className="text-xs text-[var(--ink-muted)]">Helpful</p><p className="text-lg font-bold text-emerald-600">{helpful}</p></div>
        <div className="dc-card px-3 py-2.5"><p className="text-xs text-[var(--ink-muted)]">Not helpful</p><p className="text-lg font-bold text-amber-600">{notHelpful}</p></div>
        <div className="dc-card px-3 py-2.5"><p className="text-xs text-[var(--ink-muted)]">Prompt logs</p><p className="text-lg font-bold text-[var(--ink)]">{promptLogs.length}</p></div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <form action={createArticleAction} className="dc-card space-y-3 px-3 py-2.5">
          <label htmlFor="f-title" className="block text-sm font-bold text-[var(--ink)]">Add Knowledge Article</label>
          <input id="f-title" name="title" required placeholder="Title" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none" />
          <input aria-label="Module" name="module" placeholder="Module, e.g. JOBS, FINANCE, AI" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none" />
          <textarea aria-label="Article text" name="content" required rows={8} placeholder="Clear instructions the AI can cite when answering staff questions." className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none" />
          <select name="scope" aria-label="Who can use this article" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none">
            <option value="org">This workspace only</option>
            <option value="global">Global default</option>
          </select>
          <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-sm">Save Article</SubmitButton>
        </form>

        <div className="dc-card px-3 py-2.5">
          <p className="text-sm font-bold text-[var(--ink)]">Recent AI Feedback</p>
          <div className="mt-3 space-y-3">
            {feedback.length === 0 ? <p className="text-sm text-[var(--ink-muted)]">No AI feedback yet.</p> : null}
            {feedback.map((item) => (
              <article key={item.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3">
                <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] font-semibold text-[var(--ink-muted)]">
                  <span>{plainCode(item.feature)}</span>
                  <span className={item.rating === "HELPFUL" ? "text-emerald-600" : "text-amber-600"}>{plainCode(item.rating)}</span>
                  <span>{formatEATDateTime(item.createdAt)}</span>
                </div>
                <p className="mt-2 text-xs font-semibold text-[var(--ink)]">Q: {item.question}</p>
                <p className="mt-1 line-clamp-3 text-xs text-[var(--ink-muted)]">A: {item.answer}</p>
              </article>
            ))}
          </div>
        </div>
      </div>

      <FoldSection title="Knowledge articles">
      <div className="dc-card px-3 py-2.5">
        <p className="text-sm font-bold text-[var(--ink)]">Knowledge Articles</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {articles.map((article) => (
            <article key={article.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">{article.title}</p>
                  <p className="mt-1 text-[0.8125rem] text-[var(--ink-muted)]">{plainCode(article.module)}, {article.orgId ? "your workspace" : "all workspaces"}</p>
                </div>
                <form action={toggleArticleAction}>
                  <input type="hidden" name="id" value={article.id} />
                  <input type="hidden" name="isActive" value={String(article.isActive)} />
                  <SubmitButton bare className="rounded-lg border border-[var(--line)] px-2 py-1 text-[0.8125rem] text-[var(--ink-muted)]">
                    {article.isActive ? "Disable" : "Enable"}
                  </SubmitButton>
                </form>
              </div>
              <p className="mt-2 text-xs leading-5 text-[var(--ink-muted)]">{article.content}</p>
            </article>
          ))}
        </div>
      </div>
      </FoldSection>

      <FoldSection title="Prompt logs" hint="recent questions, redacted">
      <div className="dc-card px-3 py-2.5">
        <p className="text-sm font-bold text-[var(--ink)]">Recent Redacted Prompt Logs</p>
        <div className="mt-3 space-y-2">
          {promptLogs.length === 0 ? <p className="text-sm text-[var(--ink-muted)]">No prompt logs yet.</p> : null}
          {promptLogs.map((log) => (
            <article key={log.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-xs">
              <p className="font-semibold text-[var(--ink)]">{log.feature} · {log.mode} · {log.promptVersion}</p>
              <p className="mt-1 text-[var(--ink-muted)]">{log.questionRedacted}</p>
            </article>
          ))}
        </div>
      </div>
      </FoldSection>
    </section>
  );
}
