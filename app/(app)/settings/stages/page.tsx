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
import { approvingStageKeys, checklistToText, MAX_CHECKLIST_ITEM_LENGTH, MAX_CHECKLIST_ITEMS, stageChecklist, stageClientApproves } from "@/lib/trades/stage-tools";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { STAGE_PROBLEMS, stageListProblems } from "@/lib/trades/stage-rules";
import { MAX_CUSTOM_FIELDS, MAX_STAGES, PHASE_LABEL, STAGE_PHASES } from "@/lib/trades/templates";
import { INTAKE_TYPES, INTAKE_TYPE_LABEL, intakeFieldsFromForm } from "@/lib/trades/intake-edit";
import { tradeWordsFromForm } from "@/lib/trades/new-trade";
import { learnQuietly } from "@/lib/trades/trade-learning-server";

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
    checklist: String(formData.get(`checklist_${i}`) ?? ""),
    clientApproves: formData.get(`approves_${i}`) === "on",
  }));
  // A code the form sends must be one of this business's stages, not one typed in.
  const known = new Set(trade.stages.map((s) => s.key));
  const stages = stagesFromForm(rows.map((r) => (known.has(r.key) ? r : { ...r, key: "" })));
  const problems = stageListProblems(stages);
  if (problems.length > 0) redirect(flashError(PATH, problems.map((p) => STAGE_PROBLEMS[p]).join(" ")));

  // Turning client approval off is asked once: clients then have nothing to
  // approve from their status link, and the job waits on staff instead.
  const workspace = tradeWorkspace(trade.template.key);
  const approvedBefore = approvingStageKeys(trade.stages, workspace).length > 0;
  const approvedAfter = approvingStageKeys(stages, workspace).length > 0;
  if (approvedBefore && !approvedAfter && formData.get("approvalOff") !== "on") {
    redirect(flashError(PATH, "No stage is left for the client to approve, so clients could no longer approve from their status link. Tick Turn client approval off and save again, or tick Client approves on a stage."));
  }

  // Open jobs never lose their stage: a stage that holds open jobs cannot be
  // removed or moved to another group until those jobs have moved on.
  const kept = new Map(stages.map((s) => [s.key, s.phase]));
  const touched = trade.stages.filter((s) => !kept.has(s.key) || kept.get(s.key) !== s.phase);
  if (touched.length > 0) {
    const held = await prisma.job.groupBy({
      by: ["stageKey"],
      where: { orgId, stageKey: { in: touched.map((s) => s.key) }, status: { notIn: ["COMPLETED", "DELIVERED", "CLOSED"] } },
      _count: { _all: true },
    });
    if (held.length > 0) {
      const names = held.map((h) => {
        const stage = trade.stages?.find((s) => s.key === h.stageKey);
        return `${h._count._all} at ${stage?.label ?? h.stageKey}`;
      });
      redirect(flashError(PATH, `Open jobs are still on the stages you removed or moved to another group (${names.join(", ")}). Move those jobs on first, then save again.`));
    }
  }

  await prisma.$transaction([
    prisma.orgJobStage.deleteMany({ where: { orgId } }),
    prisma.orgJobStage.createMany({
      data: stages.map((s, position) => ({
        orgId,
        key: s.key,
        label: s.label,
        clientLabel: s.clientLabel,
        phase: s.phase,
        position,
        checklist: [...(s.checklist ?? [])],
        clientApproves: Boolean(s.clientApproves),
      })),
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
  // A new trade's shared words learn from what businesses change (lib/trades/trade-learning).
  await learnQuietly(orgId);
  redirect(flash(PATH, "Stages saved"));
}

async function resetStagesAction() {
  "use server";
  const { user, orgId } = await adminSession();
  const trade = await loadOrgTrade(orgId);
  // Open jobs on a stage the trade's own list does not have go back to the
  // trade's stage for their status, so none is left on a stage that is gone.
  const ownKeys = (trade.template.stages ?? []).map((s) => s.key);
  await prisma.$transaction([
    prisma.job.updateMany({
      where: { orgId, stageKey: { notIn: ownKeys }, NOT: { stageKey: null }, status: { notIn: ["COMPLETED", "DELIVERED", "CLOSED"] } },
      data: { stageKey: null },
    }),
    prisma.orgJobStage.deleteMany({ where: { orgId } }),
  ]);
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

/** A custom trade's own intake questions ("Something else" promises them at sign up). */
async function saveIntakeAction(formData: FormData) {
  "use server";
  const { user, orgId } = await adminSession();
  const trade = await loadOrgTrade(orgId);
  if (!trade.template.custom) redirect(PATH);
  const rows = Array.from({ length: MAX_CUSTOM_FIELDS }, (_, i) => ({
    label: String(formData.get(`q_label_${i}`) ?? ""),
    type: String(formData.get(`q_type_${i}`) ?? "text"),
    required: formData.get(`q_required_${i}`) === "on",
    keep: formData.get(`q_keep_${i}`) === "on",
  }));
  const fields = intakeFieldsFromForm(rows);
  if (fields.length === 0) redirect(flashError(PATH, "Keep at least one question: the first names what each job is about."));
  await prisma.organization.update({ where: { id: orgId }, data: { intakeFields: fields } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_INTAKE_SAVED",
    summary: `Intake questions: ${fields.map((f) => f.label).join(", ")}`,
  });
  revalidatePath("/", "layout");
  // A new trade's shared words learn from what businesses change (lib/trades/trade-learning).
  await learnQuietly(orgId);
  redirect(flash(PATH, "Questions saved"));
}

/**
 * A trade typed at sign up: the words Ask Duukar drafted, the business's own
 * to change (lib/trades/new-trade). Words only.
 */
async function saveWordsAction(formData: FormData) {
  "use server";
  const { user, orgId } = await adminSession();
  const trade = await loadOrgTrade(orgId);
  if (!trade.ownWords) redirect(PATH);
  const text = (k: string) => String(formData.get(k) ?? "");
  const words = tradeWordsFromForm(trade.ownWords, {
    item: text("item"), items: text("items"), worker: text("worker"), workers: text("workers"),
    lineWord: text("lineWord"), booked: text("booked"), ready: text("ready"),
  });
  if (!words) redirect(flashError(PATH, "Fill in every word with letters only, and keep each message to one short sentence with no links or numbers."));
  await prisma.organization.update({ where: { id: orgId }, data: { tradeWords: words } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "ORG_STAGES_SAVED",
    summary: `Trade words: ${words.words.item}, ${words.words.worker}, ${words.lineWord}`,
  });
  revalidatePath("/", "layout");
  // A new trade's shared words learn from what businesses change (lib/trades/trade-learning).
  await learnQuietly(orgId);
  redirect(flash(PATH, "Words saved"));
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

  const workspace = tradeWorkspace(trade.template.key);
  const approvalOn = approvingStageKeys(trade.stages, workspace).length > 0;
  const rows = [
    ...trade.stages.map((s) => ({
      key: s.key,
      label: s.label,
      clientLabel: s.clientLabel,
      phase: s.phase as string,
      checklist: checklistToText(stageChecklist(s, workspace)),
      approves: stageClientApproves(s, workspace),
    })),
    ...Array.from({ length: Math.min(BLANK_ROWS, MAX_STAGES + BLANK_ROWS - trade.stages.length) }, () => ({ key: "", label: "", clientLabel: "", phase: "IN_REPAIR", checklist: "", approves: false })),
  ];

  return (
    <section className="max-w-4xl space-y-4">
      <form action={saveStagesAction} className={cardClass}>
        <p className={cardHead}>Job stages for {trade.template.name}</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            {trade.ownStages ? "These are your own stages." : "These are your trade's stages."} Rename them, change their order with the numbers, add one in an empty row, or tick Remove. The first stage must be Booked in and the last Handed over. A stage that still holds open jobs cannot be removed or moved to another group. At most {MAX_STAGES} stages, each with up to {MAX_CHECKLIST_ITEMS} checklist items. The client can approve a stage in the Waiting for client OK group.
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
                {/* With an outside partner turns on the outside technician flow
                    and stops client messages, so a trade does not get it. */}
                {STAGE_PHASES.filter((phase) => phase !== "REFERRED" || row.phase === "REFERRED").map((phase) => (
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
              <input
                name={`checklist_${i}`}
                defaultValue={row.checklist}
                maxLength={MAX_CHECKLIST_ITEMS * (MAX_CHECKLIST_ITEM_LENGTH + 2)}
                placeholder="Checklist, items split by semicolons"
                aria-label={`Checklist for stage ${i + 1}`}
                className={`${field} col-span-2 md:col-span-3 md:col-start-2`}
              />
              <label className="col-span-2 flex items-center gap-2 text-[0.8125rem] text-[var(--ink)] md:col-span-2">
                <input type="checkbox" name={`approves_${i}`} defaultChecked={row.approves} /> Client approves here
              </label>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-4">
            <SubmitButton pendingLabel="Saving">Save stages</SubmitButton>
            {approvalOn ? (
              <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                <input type="checkbox" name="approvalOff" /> Turn client approval off
              </label>
            ) : null}
          </div>
        </div>
      </form>

      {trade.ownWords ? (
        <form action={saveWordsAction} className={cardClass}>
          <p className={cardHead}>Words for {trade.ownWords.name}</p>
          <div className="space-y-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Ask Duukar wrote these for your trade when you signed up. Change any of them: they show on your screens, documents and client messages. Write {"{item}"} in a message where the item&apos;s name goes.
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              {([
                ["item", "One job's item", trade.ownWords.words.item],
                ["items", "Items", trade.ownWords.words.items],
                ["worker", "Who does the work", trade.ownWords.words.worker],
                ["workers", "Plural", trade.ownWords.words.workers],
                ["lineWord", "Invoice line", trade.ownWords.lineWord],
              ] as const).map(([name, label, value]) => (
                <label key={name} className="space-y-1 text-[0.75rem] font-semibold text-[var(--ink-muted)]">
                  <span>{label}</span>
                  <input name={name} defaultValue={value} maxLength={30} className={field} />
                </label>
              ))}
            </div>
            <label className="block space-y-1 text-[0.75rem] font-semibold text-[var(--ink-muted)]">
              <span>Message when a job is booked in</span>
              <input name="booked" defaultValue={trade.ownWords.messages.booked} maxLength={160} className={field} />
            </label>
            <label className="block space-y-1 text-[0.75rem] font-semibold text-[var(--ink-muted)]">
              <span>Message when a job is ready</span>
              <input name="ready" defaultValue={trade.ownWords.messages.ready} maxLength={160} className={field} />
            </label>
            <div className="flex">
              <SubmitButton pendingLabel="Saving">Save words</SubmitButton>
            </div>
          </div>
        </form>
      ) : null}

      {trade.template.custom ? (
        <form action={saveIntakeAction} className={cardClass}>
          <p className={cardHead}>Questions asked when a job is booked in</p>
          <div className="space-y-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Write the questions your staff answer for each new job. The first one names what the job is about and is always asked. Tick Keep to save the answer on the client, so their next job starts filled in. At most {MAX_CUSTOM_FIELDS} questions; clear a row to remove it.
            </p>
            <div className="hidden grid-cols-[1fr_9rem_6rem_5rem] gap-2 text-[0.75rem] font-semibold text-[var(--ink-muted)] md:grid">
              <span>Question</span>
              <span>Answer</span>
              <span>Must answer</span>
              <span>Keep</span>
            </div>
            {Array.from({ length: MAX_CUSTOM_FIELDS }, (_, i) => trade.template.intakeFields?.[i]).map((q, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 border-b border-[var(--line)] pb-3 md:grid-cols-[1fr_9rem_6rem_5rem] md:border-0 md:pb-0">
                <input name={`q_label_${i}`} defaultValue={q?.label ?? ""} maxLength={40} placeholder={i === 0 ? "Item" : "New question"} aria-label={`Question ${i + 1}`} className={field} />
                <select name={`q_type_${i}`} defaultValue={q?.type ?? "text"} aria-label={`Answer to question ${i + 1}`} className={field}>
                  {INTAKE_TYPES.map((t) => (
                    <option key={t} value={t}>{INTAKE_TYPE_LABEL[t]}</option>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name={`q_required_${i}`} defaultChecked={i === 0 || Boolean(q?.required)} disabled={i === 0} /> Must
                </label>
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name={`q_keep_${i}`} defaultChecked={Boolean(q?.keepOnClient)} /> Keep
                </label>
              </div>
            ))}
            <div className="flex">
              <SubmitButton pendingLabel="Saving">Save questions</SubmitButton>
            </div>
          </div>
        </form>
      ) : null}

      {/* A trade typed at sign up has no listed stages to go back to. */}
      {trade.ownStages && !trade.ownWords ? (
        <form action={resetStagesAction} className={cardClass}>
          <p className={cardHead}>Start again</p>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Go back to the stages {trade.template.name} comes with. Your own stages are removed.</p>
            <SubmitButton variant="secondary" pendingLabel="Resetting">Use the trade&apos;s stages</SubmitButton>
          </div>
        </form>
      ) : null}
    </section>
  );
}
