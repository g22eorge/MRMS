import { canFollow } from "@/lib/nav/page-guards";
import { revalidatePath } from "next/cache";

import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { redirect } from "next/navigation";

import { getDocumentBrandingSettings, updateBranding } from "@/lib/document-branding";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import {
  type DocKind,
  planLabel,
  resolveTemplateKey,
  templatesFor,
  templatesForAll,
  type TemplateKey,
} from "@/lib/pdf/templates";
import type { OrgPlan } from "@prisma/client";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { FoldSection } from "@/components/shared/FoldSection";
export const dynamic = "force-dynamic";

// ── Plan badge colours ────────────────────────────────────────────────────────

function planBadgeClass(plan: OrgPlan): string {
  if (plan === "STARTER")    return "bg-[var(--panel-strong)] text-[var(--ink-muted)] border border-[var(--line)]";
  if (plan === "STANDARD")   return "bg-blue-500/15 text-blue-400 border border-blue-500/20";
  if (plan === "GROWTH")     return "bg-emerald-500/15 text-emerald-400 border border-emerald-500/20";
  if (plan === "PREMIUM")    return "bg-amber-500/15 text-amber-400 border border-amber-500/20";
  if (plan === "ENTERPRISE") return "bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/20";
  return "bg-[var(--panel-strong)] text-[var(--ink-muted)]";
}

// ── Kind display helpers ──────────────────────────────────────────────────────

const KIND_LABELS: Record<DocKind, string> = {
  INVOICE:    "Invoice Templates",
  QUOTATION:  "Quotation Templates",
  JOB_CARD:   "Job Card Templates",
  RECEIPT:    "Receipt Templates",
};

const KINDS: DocKind[] = ["INVOICE", "QUOTATION", "JOB_CARD", "RECEIPT"];

const KIND_FIELD_MAP: Record<DocKind, string> = {
  INVOICE:   "invoiceTemplateKey",
  QUOTATION: "quotationTemplateKey",
  JOB_CARD:  "jobCardTemplateKey",
  RECEIPT:   "receiptTemplateKey",
};

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function DocumentTemplatesPage() {
  const { user, orgId } = await requireOrgSession();

  // Restrict to ADMIN, MANAGER, and OPS roles
  if (!can.manageUsers(user) && user.role !== "MANAGER" && user.role !== "OPS") {
    redirect("/dashboard");
  }

  const org = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { plan: true } })
    .catch(() => null);
  const plan: OrgPlan = (org?.plan as OrgPlan) ?? "STARTER";

  // No role bypasses the tier here, and the reason is structural rather than a
  // policy choice: the chosen template is stored on the organisation and outlives
  // the request, but a role bypass only exists during one. Nothing renders a PDF
  // "as an admin" — generate-invoice and friends resolve the saved key against
  // the org's plan with no notion of who asked. So a bypass could let a template
  // be saved but never let it be used, which is exactly what happened: an admin
  // on Duukar Pro could pick the Duukar Max invoice, see it saved, and get the
  // plain Default on every PDF thereafter.

  const settings = await getDocumentBrandingSettings(orgId);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = settings as any;
  const currentKeys: Record<DocKind, TemplateKey> = {
    INVOICE:   resolveTemplateKey({ kind: "INVOICE",   requestedKey: s.invoiceTemplateKey,   plan }),
    QUOTATION: resolveTemplateKey({ kind: "QUOTATION", requestedKey: s.quotationTemplateKey, plan }),
    JOB_CARD:  resolveTemplateKey({ kind: "JOB_CARD",  requestedKey: s.jobCardTemplateKey,   plan }),
    RECEIPT:   resolveTemplateKey({ kind: "RECEIPT",   requestedKey: s.receiptTemplateKey,   plan }),
  };

  // ── Server action ───────────────────────────────────────────────────────────

  async function setTemplateAction(formData: FormData) {
    "use server";
    const { user: actionUser, orgId: actionOrgId, org: actionOrg } = await requireOrgSession();
    if (!can.manageUsers(actionUser) && actionUser.role !== "MANAGER" && actionUser.role !== "OPS") {
      return;
    }
    assertOrgCanMutate({ access: actionOrg.access, userRole: actionUser.role, userAccessMode: actionUser.accessMode, kind: "GENERAL" });

    const key  = (formData.get("key")  as string | null)?.trim();
    const kind = (formData.get("kind") as string | null)?.trim() as DocKind | undefined;

    if (!key || !kind || !KIND_FIELD_MAP[kind]) return;

    const orgRow = await prisma.organization
      .findUnique({ where: { id: actionOrgId }, select: { plan: true } })
      .catch(() => null);
    const actionPlan: OrgPlan = (orgRow?.plan as OrgPlan) ?? "STARTER";

    // The same rule the renderer applies, applied here too. Server actions are
    // their own entry point, so hiding the control is not the check — this is.
    const allowed = templatesFor(kind, actionPlan);
    if (!allowed.some((t) => t.key === key)) return;

    const field = KIND_FIELD_MAP[kind];

    // One field, through the one writer. A failure is not hidden: a template
    // that looks saved and is not prints the wrong document later.
    await updateBranding(actionOrgId, { [field]: key }, { actorUserId: actionUser.id });

    revalidatePath("/documents/templates");
    revalidatePath("/settings/branding");
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Document Templates"
        description={`Default template per document type · your plan: ${planLabel(plan)}`}
        actions={canFollow("/settings/branding", user) ? <Button href="/settings/branding" variant="secondary" size="sm">Branding settings</Button> : undefined}
      />

      {KINDS.map((kind) => {
        const allTemplates = templatesForAll(kind);
        const currentKey  = currentKeys[kind];

        return (
          <FoldSection key={kind} title={KIND_LABELS[kind]} open={kind === KINDS[0]}>
          <section key={kind} className="dc-card overflow-hidden">
            <div className="hidden border-b border-[var(--line)] px-4 py-3 lg:block">
              <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">
                {KIND_LABELS[kind]}
              </p>
            </div>

            <div className="p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {allTemplates.map((t) => {
                  const isAllowed  = templatesFor(kind, plan).some((d) => d.key === t.key);
                  const isCurrent  = t.key === currentKey;

                  return (
                    <div
                      key={t.key}
                      className={[
                        "dc-card relative flex min-w-0 flex-col overflow-hidden transition",
                        isCurrent ? "shadow-[var(--dc-shadow-hover)]" : "",
                        !isAllowed ? "opacity-60" : "",
                      ].join(" ")}
                    >
                      {/* Colour swatch / current rail */}
                      <div className={`h-1.5 w-full ${isCurrent ? "bg-[var(--accent)]" : t.previewColor}`} />

                      {/* Card body */}
                      <div className="flex flex-1 flex-col gap-1.5 p-3">
                        {/* Top row: number badge + status badges */}
                        <div className="flex items-center justify-between gap-1">
                          <span className="rounded bg-[var(--panel-strong)] px-1.5 py-0.5 text-[0.75rem] font-bold tabular-nums text-[var(--ink-muted)]">
                            T-{String(t.templateNumber).padStart(2, "0")}
                          </span>
                          <div className="flex items-center gap-1">
                            {t.templateNumber === 1 && !isCurrent && (
                              <StatusBadge tone="success">Recommended</StatusBadge>
                            )}
                            {isCurrent ? (
                              <StatusBadge tone="accent">Current</StatusBadge>
                            ) : null}
                          </div>
                        </div>

                        {/* Label */}
                        <p className="text-[0.8125rem] font-semibold leading-tight text-[var(--ink)]">
                          {t.label}
                        </p>

                        {/* Description */}
                        <p className="text-[0.75rem] leading-snug text-[var(--ink-muted)]">
                          {t.description}
                        </p>

                        {/* Plan badge */}
                        <span className={`mt-0.5 inline-flex w-fit items-center rounded-full px-1.5 py-0.5 text-[0.75rem] font-semibold ${planBadgeClass(t.minPlan)}`}>
                          {planLabel(t.minPlan)}
                        </span>
                      </div>

                      {/* Action row — compact, one line */}
                      <div className="flex items-center gap-1.5 border-t border-[var(--line)] px-2.5 py-2">
                        <a
                          href={`/api/templates/preview?key=${t.key}&kind=${kind}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Preview PDF"
                          className="flex h-10 w-10 shrink-0 sm:h-7 sm:w-7 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)]"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                        </a>
                        {isAllowed ? (
                          isCurrent ? (
                            <span className="text-[0.75rem] font-semibold text-emerald-600">Active</span>
                          ) : (
                            <form action={setTemplateAction} className="min-w-0 flex-1">
                              <input type="hidden" name="key"  value={t.key} />
                              <input type="hidden" name="kind" value={kind}  />
                              <SubmitButton variant="secondary" size="sm" fullWidth>Set default</SubmitButton>
                            </form>
                          )
                        ) : (
                          <span className="truncate text-[0.75rem] text-[var(--ink-muted)]">Needs {planLabel(t.minPlan)}</span>
                        )}
                      </div>

                      {/* Lock overlay for locked templates */}
                      {!isAllowed ? (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-[var(--panel)]/60">
                          <svg aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-6 w-6 text-[var(--ink-muted)]/50"
                          >
                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
          </FoldSection>
        );
      })}

    </div>
  );
}
