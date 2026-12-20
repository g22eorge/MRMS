// Reads the live session and org-scoped rows, so it is never prerendered.
export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { flash, flashError } from "@/lib/flash";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { pageAdmits } from "@/lib/nav/page-guards";
import { prisma } from "@/lib/prisma";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { stagesFromForm, type StageFormRow } from "@/lib/trades/stage-edit";
import { STAGE_PROBLEMS, stageListProblems } from "@/lib/trades/stage-rules";
import { MAX_STAGES, PHASE_LABEL, STAGE_PHASES } from "@/lib/trades/templates";

/**
 * A business's own job stages (trade templates, step 7). It starts from its
 * trade's stages; renaming, adding, reordering or removing one saves the whole
 * list as its own. Each stage sits on a phase, which decides what the system
 * does there (an invoice on handover, an approval, collection reminders).
 * Repair has no stage list, so the page explains that instead.
 */

const PATH = "/settings/stages";
const BLANK_ROWS = 3;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";

async function adminSession() {
  const session = await requireOrgSession();
  if (!pageAdmits("/settings/stages", session.user)) redirect("/settings");
  // Read-only, suspended and impersonated sessions change nothing (lib/session.ts).
  assertOrgCanMutate({ access: session.org.access, userRole: session.user.role, userAccessMode: session.user.accessMode, kind: "GENERAL" });
  return session;
}

async function saveStagesAction(formData: FormData) {
  "use server";
  const { user, orgId } = await adminSession();
  const trade = await loadOrgTrade(orgId);
  if (!trade.stages) redirect(PATH);

  const count = Math.min(Number(formData.get("count") ?? 0) || 0, MAX_STAGES + BLANK_ROWS);
  const rows: StageFormRow[] = Array.from({ length: count }, (_, i) => ({
    key: String(formData.get(`key_${i}`) ?? ""),
    label: String(formData.get(`label_${i}`) ?? ""),
    clientLabel: String(formData.get(`client_${i}`) ?? ""),
    phase: String(formData.get(`phase_${i}`) ?? ""),
    position: Number(formData.get(`position_${i}`) ?? i + 1) || i + 1,
    remove: formData.get(`remove_${i}`) === "on",
  }));
  // A code the form sends must be one of this business's stages, not one typed in.
  const known = new Set(trade.stages.map((s) => s.key));
  const stages = stagesFromForm(rows.map((r) => (known.has(r.key) ? r : { ...r, key: "" })));
  const problems = stageListProblems(stages);
  if (problems.length > 0) redirect(flashError(PATH, problems.map((p) => STAGE_PROBLEMS[p]).join(" ")));

  await prisma.$transaction([
    prisma.orgJobStage.deleteMany({ where: { orgId } }),
    prisma.orgJobStage.createMany({
      data: stages.map((s, position) => ({ orgId, key: s.key, label: s.label, clientLabel: s.clientLabel, phase: s.phase, position })),
    }),
  ]);
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_STAGES_SAVED",
    summary: `Job stages: ${stages.map((s) => s.label).join(", ")}`,
  });
  revalidatePath("/", "layout");
  redirect(flash(PATH, "Stages saved"));
}

async function resetStagesAction() {
  "use server";
  const { user, orgId } = await adminSession();
  await prisma.orgJobStage.deleteMany({ where: { orgId } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_STAGES_RESET",
    summary: "Job stages back to the trade's own",
  });
  revalidatePath("/", "layout");
  redirect(flash(PATH, "Stages are back to your trade's own"));
}

export default async function StagesPage() {
  const { user, orgId } = await requireOrgSession();
  if (!pageAdmits("/settings/stages", user)) redirect("/settings");
  const trade = await loadOrgTrade(orgId);

  if (!trade.stages) {
    return (
      <section className="max-w-3xl">
        <div className={cardClass}>
          <p className={cardHead}>Job stages</p>
          <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
            {trade.template.name} jobs follow the repair steps: received, diagnosis, approval, repair, ready and collected. They cannot be changed here.
          </p>
        </div>
      </section>
    );
  }

  const rows = [
    ...trade.stages.map((s) => ({ key: s.key, label: s.label, clientLabel: s.clientLabel, phase: s.phase as string })),
    ...Array.from({ length: Math.min(BLANK_ROWS, MAX_STAGES + BLANK_ROWS - trade.stages.length) }, () => ({ key: "", label: "", clientLabel: "", phase: "IN_REPAIR" })),
  ];

  return (
    <section className="max-w-4xl space-y-4">
      <form action={saveStagesAction} className={cardClass}>
        <p className={cardHead}>Job stages for {trade.template.name}</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            {trade.ownStages ? "These are your own stages." : "These are your trade's stages."} Rename them, change their order with the numbers, add one in an empty row, or tick Remove. The first stage must be Booked in and the last Handed over. A job on a removed stage moves to the first stage of its group. At most {MAX_STAGES} stages.
          </p>
          <input type="hidden" name="count" value={rows.length} />
          <div className="hidden grid-cols-[3.5rem_1fr_1fr_11rem_4.5rem] gap-2 text-[0.75rem] font-semibold text-[var(--ink-muted)] md:grid">
            <span>Order</span>
            <span>Name staff see</span>
            <span>Words the client sees</span>
            <span>Group</span>
            <span>Remove</span>
          </div>
          {rows.map((row, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 border-b border-[var(--line)] pb-3 md:grid-cols-[3.5rem_1fr_1fr_11rem_4.5rem] md:border-0 md:pb-0">
              <input type="hidden" name={`key_${i}`} value={row.key} />
              <input name={`position_${i}`} type="number" min={1} defaultValue={i + 1} aria-label={`Order of stage ${i + 1}`} className={field} />
              <input name={`label_${i}`} defaultValue={row.label} maxLength={40} placeholder={row.key ? "" : "New stage"} aria-label={`Name of stage ${i + 1}`} className={field} />
              <input name={`client_${i}`} defaultValue={row.clientLabel} maxLength={60} aria-label={`Client words for stage ${i + 1}`} className={field} />
              <select name={`phase_${i}`} defaultValue={row.phase} aria-label={`Group of stage ${i + 1}`} className={field}>
                {STAGE_PHASES.map((phase) => (
                  <option key={phase} value={phase}>{PHASE_LABEL[phase]}</option>
                ))}
              </select>
              {row.key ? (
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name={`remove_${i}`} /> Remove
                </label>
              ) : (
                <span />
              )}
            </div>
          ))}
          <div className="flex justify-end">
            <SubmitButton>Save stages</SubmitButton>
          </div>
        </div>
      </form>

      {trade.ownStages ? (
        <form action={resetStagesAction} className={cardClass}>
          <p className={cardHead}>Start again</p>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Go back to the stages {trade.template.name} comes with. Your own stages are removed.</p>
            <SubmitButton variant="secondary">Use the trade&apos;s stages</SubmitButton>
          </div>
        </form>
      ) : null}
    </section>
  );
}
