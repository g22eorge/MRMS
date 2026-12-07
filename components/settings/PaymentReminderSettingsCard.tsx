import { revalidatePath } from "next/cache";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatMoney } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { reminderState } from "@/lib/notifications/reminder-state";

/**
 * The switch for automatic payment reminders.
 *
 * Written to make the safe path the easy one. A new organisation starts off and
 * in preview, and the copy says what each control actually costs rather than
 * naming the field — because the person turning this on is deciding to let the
 * system speak to their customers unprompted, and should be able to see the
 * consequences from the form.
 */

type Settings = {
  enabled: boolean;
  dryRun: boolean;
  paymentTermsDays: number;
  manualReviewAbove: number;
  statementForMultiInvoice: boolean;
  quietHourStart: number;
  quietHourEnd: number;
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] tabular-nums";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const tick = "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2";

export function PaymentReminderSettingsCard({ orgId, settings }: { orgId: string; settings: Settings | null }) {
  const s: Settings = settings ?? {
    enabled: false,
    dryRun: true,
    paymentTermsDays: 30,
    manualReviewAbove: 2_000_000,
    statementForMultiInvoice: true,
    quietHourStart: 8,
    quietHourEnd: 20,
  };

  async function saveAction(formData: FormData) {
    "use server";
    const { user, orgId: actorOrg, org } = await requireOrgSession();
    if (user.role !== "ADMIN" || actorOrg !== orgId) return;
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const num = (key: string, fallback: number, min: number, max: number) => {
      const v = Number(String(formData.get(key) ?? "").replace(/,/g, "").trim());
      if (!Number.isFinite(v)) return fallback;
      return Math.min(max, Math.max(min, v));
    };
    const enabled = formData.get("enabled") === "on";
    // Turning the feature on cannot also turn preview off in the same save.
    // Two deliberate actions, so nobody reaches a live send by ticking one box.
    const dryRun = enabled && !settings?.enabled ? true : formData.get("dryRun") === "on";

    const data = {
      enabled,
      dryRun,
      paymentTermsDays: num("paymentTermsDays", 30, 1, 180),
      manualReviewAbove: num("manualReviewAbove", 2_000_000, 0, 1_000_000_000),
      statementForMultiInvoice: formData.get("statementForMultiInvoice") === "on",
      quietHourStart: num("quietHourStart", 8, 0, 23),
      quietHourEnd: num("quietHourEnd", 20, 1, 24),
    };
    await prisma.paymentReminderSettings.upsert({
      where: { orgId },
      update: data,
      create: { orgId, ...data },
    });
    revalidatePath("/settings/notifications");
  }

  const state = reminderState(settings);

  return (
    <form action={saveAction} className={cardClass}>
      <p className={cardHead}>Payment reminders</p>

      {/* What the two switches below currently add up to. Each explains itself;
          neither said what the pair amounts to, and "on but still previewing"
          is the combination a business is most likely to misread as working. */}
      <div
        className={`border-b px-4 py-2.5 ${
          state.mode === "live"
            ? "border-emerald-500/30 bg-emerald-500/10"
            : state.looksOnButSendsNothing
              ? "border-amber-500/30 bg-amber-500/10"
              : "border-[var(--line)] bg-[var(--panel-strong)]"
        }`}
      >
        <p
          className={`text-[0.8125rem] font-semibold ${
            state.mode === "live"
              ? "text-emerald-700 dark:text-emerald-400"
              : state.looksOnButSendsNothing
                ? "text-amber-700 dark:text-amber-400"
                : "text-[var(--ink-muted)]"
          }`}
        >
          {state.headline}
        </p>
        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{state.detail}</p>
      </div>

      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          A client is reminded a week before the due date, on the day, then twice after. Nothing is sent in the first three weeks of a 30-day term, and a bill three weeks late is left to a person.
        </p>

        <label className={tick}>
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
          <span className="min-w-0">
            <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">Send automatic reminders</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">
              Runs every day. What is owed is checked at the moment of sending, so a paid invoice is not chased.
            </span>
          </span>
        </label>

        <label className={tick}>
          <input type="checkbox" name="dryRun" defaultChecked={s.dryRun} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
          <span className="min-w-0">
            <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">Preview only: list the reminders, send nothing</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">
              Leave this on for two weeks and read the list of messages sent. Turning reminders on always starts
              in preview. Clearing this is a separate save, made on purpose.
            </span>
          </span>
        </label>

        <label className={tick}>
          <input
            type="checkbox"
            name="statementForMultiInvoice"
            defaultChecked={s.statementForMultiInvoice}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">One statement for a client with several unpaid invoices</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">
              Otherwise a client with ten invoices gets ten messages in one morning.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="reminder-terms" className={label}>Days a client has to pay</label>
            <input id="reminder-terms" name="paymentTermsDays" type="number" min="1" max="180" defaultValue={s.paymentTermsDays} className={field} />
          </div>
          <div>
            <label htmlFor="reminder-review-above" className={label}>Leave to a person when more than this is owed</label>
            <input id="reminder-review-above" name="manualReviewAbove" type="number" min="0" step="any" defaultValue={s.manualReviewAbove} className={field} />
          </div>
          <div>
            <label htmlFor="reminder-quiet-start" className={label}>Earliest hour to send (0 to 23)</label>
            <input id="reminder-quiet-start" name="quietHourStart" type="number" min="0" max="23" defaultValue={s.quietHourStart} className={field} />
          </div>
          <div>
            <label htmlFor="reminder-quiet-end" className={label}>Latest hour to send (1 to 24)</label>
            <input id="reminder-quiet-end" name="quietHourEnd" type="number" min="1" max="24" defaultValue={s.quietHourEnd} className={field} />
          </div>
        </div>

        <p className="text-[0.75rem] text-[var(--ink-muted)]">
          Amounts above {formatMoney(s.manualReviewAbove, "UGX")} are never chased automatically: a
          large debt needs a conversation. Reminders are sent only
          between {String(s.quietHourStart).padStart(2, "0")}:00 and{" "}
          {String(s.quietHourEnd).padStart(2, "0")}:00.
        </p>
      </div>

      <div className="flex justify-end border-t border-[var(--line)] px-4 py-3">
        <SubmitButton pendingLabel="Saving">Save reminder settings</SubmitButton>
      </div>
    </form>
  );
}
