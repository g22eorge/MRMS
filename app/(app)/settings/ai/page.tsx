// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ensureDefaultAiKnowledge } from "@/lib/ai-knowledge";
import { sharedArticleInTradeWords } from "@/lib/ai-knowledge/articles";
import { loadScreenWords } from "@/lib/trades/screen-words";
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
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { readFailed } from "@/lib/read-failed";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** Marks a box that must be filled in. */
function Star() {
  return <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>;
}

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
  };
  const before = await prisma.aiOrgSettings.findUnique({
    where: { orgId },
    select: { aiEnabled: true, guideEnabled: true, insightsEnabled: true, allowOrgKnowledge: true, allowPromptLogging: true },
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

  const [storedArticles, feedback, promptLogs, settings] = await Promise.all([
    prisma.aiKnowledgeArticle.findMany({
      where: { OR: [{ orgId }, { orgId: null }] },
      orderBy: [{ orgId: "desc" }, { updatedAt: "desc" }],
      take: 80,
    }).catch(readFailed("(app)/settings/ai/page.tsx", [])),
    prisma.aiFeedback.findMany({
      where: { OR: [{ orgId }, { orgId: null }] },
      orderBy: { createdAt: "desc" },
      take: 40,
    }).catch(readFailed("(app)/settings/ai/page.tsx", [])),
    prisma.aiPromptLog.findMany({
      where: { orgId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }).catch(readFailed("(app)/settings/ai/page.tsx", [])),
    prisma.aiOrgSettings.upsert({ where: { orgId }, update: {}, create: { orgId } }).catch(readFailed("(app)/settings/ai/page.tsx", null)),
  ]);
  // Shared articles read in this business's trade words; its own stay as written.
  const sw = await loadScreenWords(orgId);
  const articles = storedArticles.map((a) => (a.orgId === null ? sharedArticleInTradeWords(a, sw) : a));

  const helpful = feedback.filter((item) => item.rating === "HELPFUL").length;
  const notHelpful = feedback.filter((item) => item.rating === "NOT_HELPFUL").length;

  const articleState = (article: (typeof articles)[number]) => (
    <StatusBadge tone={article.isActive ? "success" : "neutral"}>{article.isActive ? "In use" : "Off"}</StatusBadge>
  );
  // A shared Duukar article is every workspace's; only the platform admin
  // turns it off. A business admin's button did nothing, so it is not shown.
  const mayToggle = (article: (typeof articles)[number]) => article.orgId === orgId || isPlatformAdminEmail(user.email);
  const articleToggle = (article: (typeof articles)[number]) => !mayToggle(article) ? (
    <span className="text-[0.75rem] text-[var(--ink-muted)]">Shared by Duukar</span>
  ) : (
    <form action={toggleArticleAction}>
      <input type="hidden" name="id" value={article.id} />
      <input type="hidden" name="isActive" value={String(article.isActive)} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Saving">
        {article.isActive ? "Turn off" : "Turn on"}
      </SubmitButton>
    </form>
  );
  const ratingBadge = (rating: string) => (
    <StatusBadge tone={rating === "HELPFUL" ? "success" : "warning"}>{plainCode(rating)}</StatusBadge>
  );

  return (
    <section className="space-y-4">
      <FormErrorBanner message={params.error} />

      {saved && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">
          AI settings saved.
        </p>
      )}

      <form action={saveSettingsAction} className={cardClass}>
        <p className={cardHead}>What the AI may do</p>
        <div className="space-y-3 px-4 py-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[
              ["aiEnabled", "Use AI in this workspace"],
              ["guideEnabled", "AI helper that answers staff questions"],
              ["insightsEnabled", "Ask Duukar: answers from your own figures"],
              ["allowOrgKnowledge", "Let the AI read your own help articles"],
              ["allowPromptLogging", "Keep the questions asked, with private details removed"],
            ].map(([name, label]) => (
              <label key={name} className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]">
                <input type="checkbox" name={name} defaultChecked={settings ? Boolean(settings[name as keyof typeof settings]) : true} />
                {label}
              </label>
            ))}
          </div>
          <SubmitButton pendingLabel="Saving">Save AI settings</SubmitButton>
        </div>
      </form>

      <div className={cardClass}>
        <p className={cardHead}>How the answers were rated</p>
        <dl className="grid grid-cols-3 divide-x divide-[var(--line)] text-[0.8125rem]">
          <div className="px-4 py-3">
            <dt className="text-[var(--ink-muted)]">Helpful</dt>
            <dd className="text-[1.0625rem] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{helpful}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="text-[var(--ink-muted)]">Not helpful</dt>
            <dd className="text-[1.0625rem] font-bold tabular-nums text-amber-700 dark:text-amber-400">{notHelpful}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="text-[var(--ink-muted)]">Questions kept</dt>
            <dd className="text-[1.0625rem] font-bold tabular-nums text-[var(--ink)]">{promptLogs.length}</dd>
          </div>
        </dl>
      </div>

      <form action={createArticleAction} className={cardClass}>
        <p className={cardHead}>Add a help article</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            The AI reads these articles when it answers staff questions.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="f-title" className={labelClass}>Title <Star /></label>
              <input id="f-title" name="title" required className={field} />
            </div>
            <div>
              <label htmlFor="f-module" className={labelClass}>Part of the app it is about</label>
              <input id="f-module" name="module" className={field} />
            </div>
          </div>
          <div>
            <label htmlFor="f-content" className={labelClass}>What the AI should know <Star /></label>
            <textarea id="f-content" name="content" required rows={8} className={field} />
          </div>
          <div className="max-w-md">
            <label htmlFor="f-scope" className={labelClass}>Who can use this article</label>
            <select id="f-scope" name="scope" className={field}>
              <option value="org">This workspace only</option>
              <option value="global">Every workspace</option>
            </select>
          </div>
          <SubmitButton pendingLabel="Saving">Save article</SubmitButton>
        </div>
      </form>

      <FoldSection title="Help articles">
        <div className={cardClass}>
          <p className={cardHead}>Help articles</p>
          <DataTable
            frameless
            rows={articles}
            getRowKey={(article) => article.id}
            empty="No help articles yet."
            columns={[
              {
                key: "title",
                header: "Article",
                className: "align-top",
                cell: (article) => (
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{article.title}</p>
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">{plainCode(article.module)}, {article.orgId ? "your workspace" : "all workspaces"}</p>
                  </div>
                ),
              },
              {
                key: "content",
                header: "What it says",
                className: "align-top text-[var(--ink-muted)]",
                cell: (article) => <p className="line-clamp-3 max-w-xl [overflow-wrap:anywhere]">{article.content}</p>,
              },
              { key: "state", header: "Now", className: "align-top whitespace-nowrap", cell: articleState },
            ]}
            actions={articleToggle}
            renderMobileCard={(article) => (
              <div className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{article.title}</p>
                  {articleState(article)}
                </div>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{plainCode(article.module)}, {article.orgId ? "your workspace" : "all workspaces"}</p>
                <p className="line-clamp-3 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{article.content}</p>
                {articleToggle(article)}
              </div>
            )}
          />
        </div>
      </FoldSection>

      <FoldSection title="What staff said about the answers">
        <div className={cardClass}>
          <p className={cardHead}>What staff said about the answers</p>
          <DataTable
            frameless
            rows={feedback}
            getRowKey={(item) => item.id}
            empty="Nobody has rated an answer yet."
            columns={[
              {
                key: "question",
                header: "Question and answer",
                className: "align-top",
                cell: (item) => (
                  <div className="min-w-0 max-w-2xl">
                    <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.question}</p>
                    <p className="line-clamp-3 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{item.answer}</p>
                  </div>
                ),
              },
              { key: "rating", header: "Rated", className: "align-top whitespace-nowrap", cell: (item) => ratingBadge(item.rating) },
              { key: "feature", header: "Asked in", className: "hidden align-top xl:table-cell", headerClassName: "hidden xl:table-cell", cell: (item) => plainCode(item.feature) },
              { key: "when", header: "When", className: "align-top whitespace-nowrap text-[var(--ink-muted)]", cell: (item) => formatEATDateTime(item.createdAt) },
            ]}
            renderMobileCard={(item) => (
              <div className="space-y-1.5 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.question}</p>
                  {ratingBadge(item.rating)}
                </div>
                <p className="line-clamp-3 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{item.answer}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{plainCode(item.feature)}, {formatEATDateTime(item.createdAt)}</p>
              </div>
            )}
          />
        </div>
      </FoldSection>

      <FoldSection title="Questions asked" hint="private details removed">
        <div className={cardClass}>
          <p className={cardHead}>Questions asked, with private details removed</p>
          <DataTable
            frameless
            rows={promptLogs}
            getRowKey={(log) => log.id}
            empty="No questions kept yet."
            columns={[
              {
                key: "question",
                header: "Question",
                className: "align-top",
                cell: (log) => <p className="max-w-2xl text-[var(--ink)] [overflow-wrap:anywhere]">{log.questionRedacted}</p>,
              },
              { key: "feature", header: "Asked in", className: "align-top whitespace-nowrap", cell: (log) => plainCode(log.feature) },
              { key: "mode", header: "Answered by", className: "hidden align-top whitespace-nowrap xl:table-cell", headerClassName: "hidden xl:table-cell", cell: (log) => plainCode(log.mode) },
              { key: "when", header: "When", className: "align-top whitespace-nowrap text-[var(--ink-muted)]", cell: (log) => formatEATDateTime(log.createdAt) },
            ]}
            renderMobileCard={(log) => (
              <div className="space-y-1 px-4 py-3">
                <p className="text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{log.questionRedacted}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{plainCode(log.feature)}, {plainCode(log.mode)}, {formatEATDateTime(log.createdAt)}</p>
              </div>
            )}
          />
        </div>
      </FoldSection>
    </section>
  );
}
