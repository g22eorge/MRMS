import { revalidatePath } from "next/cache";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { FOLLOW_UP_TEMPLATES } from "@/lib/follow-ups/messages";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { prisma } from "@/lib/prisma";

type Settings = { enabled: boolean; dryRun: boolean; whatsAppApproved: boolean; minSaleAmount: number };

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] tabular-nums";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const tick = "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2";
const box = "mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]";
const tickText = "block text-[0.8125rem] font-medium text-[var(--ink)]";

/** Turning on client follow-ups (lib/follow-ups), and the wording to have Meta approve. */
export function FollowUpSettingsCard({ orgId, settings }: { orgId: string; settings: Settings | null }) {
  const s: Settings = settings ?? { enabled: false, dryRun: true, whatsAppApproved: false, minSaleAmount: 100_000 };

  async function saveAction(formData: FormData) {
    "use server";
    const { user, orgId: actorOrg, org } = await requireOrgSession();
    if (user.role !== "ADMIN" || actorOrg !== orgId) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const before = await prisma.followUpSettings.findUnique({ where: { orgId } });
    const enabled = formData.get("enabled") === "on";
    const amount = Number(String(formData.get("minSaleAmount") ?? "").replace(/,/g, "").trim());
    const data = {
      enabled,
      // As with payment reminders: turning it on starts in preview, always.
      dryRun: enabled && !before?.enabled ? true : formData.get("dryRun") === "on",
      whatsAppApproved: formData.get("whatsAppApproved") === "on",
      minSaleAmount: Number.isFinite(amount) ? Math.min(1_000_000_000, Math.max(0, Math.round(amount))) : 100_000,
    };
    await prisma.followUpSettings.upsert({ where: { orgId }, update: data, create: { orgId, ...data } });
    await writeSystemAuditEvent({
      orgId, actorUserId: user.id, entityType: "Organization", entityId: orgId, action: "FOLLOW_UPS_SET",
      summary: !data.enabled ? "Client follow-ups turned off" : data.dryRun ? "Client follow-ups on, in preview" : "Client follow-ups on, sending",
      after: data,
    }).catch(() => null);
    revalidatePath("/settings/notifications");
  }

  const state = !s.enabled ? "Follow-ups are off" : s.dryRun ? "In preview: nothing is reaching clients" : "Follow-ups are being sent";
  const tone = !s.enabled
    ? "border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"
    : s.dryRun
      ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";

  return (
    <form action={saveAction} className={cardClass}>
      <p className={cardHead}>Client follow-ups</p>
      <p className={`border-b px-4 py-2.5 text-[0.8125rem] font-semibold ${tone}`}>{state}</p>

      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">Sent a week and six months after a repair or a sale.</p>

        <label className={tick}>
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} className={box} />
          <span className={tickText}>Send follow-ups</span>
        </label>
        <label className={tick}>
          <input type="checkbox" name="dryRun" defaultChecked={s.dryRun} className={box} />
          <span className={tickText}>Preview only: list the messages, send nothing</span>
        </label>
        <label className={tick}>
          <input type="checkbox" name="whatsAppApproved" defaultChecked={s.whatsAppApproved} className={box} />
          <span className="min-w-0">
            <span className={tickText}>Meta approved all four WhatsApp messages</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">Until then, most clients can only be emailed.</span>
          </span>
        </label>

        <div className="sm:max-w-[50%]">
          <label htmlFor="follow-up-min-sale" className={label}>Leave out sales below</label>
          <input id="follow-up-min-sale" name="minSaleAmount" type="number" min="0" step="1" defaultValue={s.minSaleAmount} className={field} />
        </div>

        <details>
          <summary className="cursor-pointer text-[0.8125rem] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]">Messages to submit to Meta</summary>
          <ul className="mt-3 space-y-2">
            {FOLLOW_UP_TEMPLATES.map((t) => (
              <li key={t.name} className="rounded-lg border border-[var(--line)] px-3 py-2">
                <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{t.label}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]"><span className="mono">{t.name}</span>, {t.category}, English</p>
                <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[0.75rem] text-[var(--ink)] [overflow-wrap:anywhere]">{t.body}</pre>
              </li>
            ))}
          </ul>
        </details>
      </div>

      <div className="flex justify-end border-t border-[var(--line)] px-4 py-3">
        <SubmitButton pendingLabel="Saving">Save follow-ups</SubmitButton>
      </div>
    </form>
  );
}
