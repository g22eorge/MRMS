"use client";

import type { OrgModule } from "@prisma/client";
import { useState } from "react";

import { ModuleIcon } from "@/components/shared/ModuleIcon";
import { submitAfterConfirm, useConfirm } from "@/components/shared/useConfirm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ALL_MODULES, MODULE_DESCRIPTIONS, MODULE_LABELS } from "@/lib/module-catalog";

const names = (modules: OrgModule[]) => modules.map((module) => MODULE_LABELS[module]).join(", ");

/**
 * Which modules a business has, changed together and saved once. `granted` is
 * empty for a business from before modules were chosen, which has them all:
 * every box starts ticked, so saving one change cannot take the others away.
 */
export function ModuleAccessForm({
  action,
  orgId,
  orgName,
  granted,
}: {
  action: (formData: FormData) => void | Promise<void>;
  orgId: string;
  orgName: string;
  granted: OrgModule[];
}) {
  const before = granted.length === 0 ? ALL_MODULES : granted;
  const [on, setOn] = useState<ReadonlySet<OrgModule>>(new Set(before));
  const [ask, dialog] = useConfirm();

  const added = ALL_MODULES.filter((module) => on.has(module) && !before.includes(module));
  const removed = ALL_MODULES.filter((module) => !on.has(module) && before.includes(module));
  const changes = added.length + removed.length;

  const toggle = (module: OrgModule) => {
    const next = new Set(on);
    if (next.has(module)) next.delete(module);
    else next.add(module);
    setOn(next);
  };

  return (
    <form action={action}>
      <input type="hidden" name="orgId" value={orgId} />
      {/* What this page started from: refused if the business changed it since. */}
      <input type="hidden" name="before" value={before.join(",")} />
      <ul className="divide-y divide-[var(--line)]">
        {ALL_MODULES.map((module) => (
          <li key={module}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--panel-strong)]">
              <input type="checkbox" name="modules" value={module} checked={on.has(module)} onChange={() => toggle(module)} className="h-4 w-4 shrink-0 accent-[var(--accent)]" />
              <ModuleIcon module={module} className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              <span className="min-w-0">
                <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{MODULE_LABELS[module]}</span>
                <span className="block text-[0.75rem] text-[var(--ink-muted)]">{MODULE_DESCRIPTIONS[module]}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-3">
        <p className="text-[0.75rem] text-[var(--ink-muted)]" aria-live="polite">
          {on.size === 0
            ? "A business needs at least one module."
            : changes === 0
              ? `${on.size} of ${ALL_MODULES.length} on`
              : [added.length ? `Turning on ${names(added)}` : "", removed.length ? `Turning off ${names(removed)}` : ""].filter(Boolean).join(". ")}
        </p>
        <SubmitButton
          disabled={changes === 0 || on.size === 0}
          onClick={submitAfterConfirm(
            ask,
            {
              title: "Turn modules off?",
              description: `${orgName} will no longer see ${names(removed)}. Their records are kept and come back if you turn it on again.`,
              confirmLabel: "Save changes",
              variant: "danger",
            },
            () => removed.length > 0,
          )}
        >
          Save changes
        </SubmitButton>
      </div>
      {dialog}
    </form>
  );
}
