"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OrgModule } from "@prisma/client";

import { setOrgModuleAction, type ModuleChangeResult } from "@/app/(app)/settings/billing/module-actions";
import { ALL_MODULES, MODULE_LABELS, MODULE_DESCRIPTIONS, TRADE_JOBS_DESCRIPTION } from "@/lib/module-catalog";
import { ModuleIcon } from "@/components/shared/ModuleIcon";
import { formatMoney } from "@/lib/currency";
import { buttonClasses } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";

/**
 * Turning modules on and off, for the business rather than for support.
 *
 * The list used to be read-only, with a line explaining that a platform
 * administrator could change it. That put a support request between a customer
 * and a feature they are entitled to.
 *
 * Adding a module the plan does not cover is refused by the server with the
 * plan it needs and the price, which is shown here as a prompt rather than
 * applied. Nobody's bill moves because they pressed a toggle.
 *
 * A trial gets the same controls: it has only the modules chosen at sign-up.
 */
export function OrgModuleControls({
  enabled,
  canEdit,
  offered = ALL_MODULES,
  jobsLabel,
}: {
  enabled: OrgModule[];
  canEdit: boolean;
  /** The modules this business's trade may have (lib/trades/modules). */
  offered?: OrgModule[];
  /** What the jobs module is called for a business with a trade. */
  jobsLabel?: string;
}) {
  const label = (m: OrgModule) => (m === "JOBS" && jobsLabel ? jobsLabel : MODULE_LABELS[m]);
  const description = (m: OrgModule) => (m === "JOBS" && jobsLabel ? TRADE_JOBS_DESCRIPTION : MODULE_DESCRIPTIONS[m]);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<OrgModule | null>(null);
  const [result, setResult] = useState<ModuleChangeResult | null>(null);

  const on = new Set(enabled);

  function change(module: OrgModule, enable: boolean) {
    setBusy(module);
    setResult(null);
    const data = new FormData();
    data.set("module", module);
    data.set("enable", String(enable));
    startTransition(async () => {
      const res = await setOrgModuleAction(data);
      setResult(res);
      setBusy(null);
      if (res.ok) router.refresh();
    });
  }

  const state = (m: OrgModule) => (
    <StatusBadge tone={on.has(m) ? "success" : "neutral"}>{on.has(m) ? "On" : "Off"}</StatusBadge>
  );

  const toggle = (m: OrgModule) =>
    canEdit ? (
      <button
        type="button"
        disabled={pending && busy === m}
        onClick={() => change(m, !on.has(m))}
        className={buttonClasses("secondary", "sm")}
      >
        {busy === m ? "Saving" : on.has(m) ? "Turn off" : "Turn on"}
      </button>
    ) : null;

  return (
    <div>
      <DataTable
        frameless
        rows={offered}
        getRowKey={(m) => m}
        columns={[
          {
            key: "module",
            header: "Module",
            cell: (m) => (
              <div className="flex min-w-0 items-start gap-3">
                <ModuleIcon module={m} className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">{label(m)}</p>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">{description(m)}</p>
                </div>
              </div>
            ),
          },
          { key: "state", header: "Now", className: "whitespace-nowrap", cell: state },
        ]}
        actions={canEdit ? toggle : undefined}
        renderMobileCard={(m) => (
          <div className="space-y-2 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)]">{label(m)}</p>
              {state(m)}
            </div>
            <p className="text-[0.75rem] text-[var(--ink-muted)]">{description(m)}</p>
            {toggle(m)}
          </div>
        )}
      />

      {/* An upgrade is offered, never performed. */}
      {result && !result.ok && "needsUpgrade" in result && (
        <div role="alert" className="border-t border-[var(--line)] bg-amber-500/10 px-4 py-3 text-[0.8125rem]">
          <p className="font-semibold text-amber-700 dark:text-amber-400">{result.error}</p>
          <p className="mt-0.5 text-[var(--ink-muted)]">
            {result.monthlyPrice != null
              ? `${result.requiredPlanLabel} is ${formatMoney(result.monthlyPrice)} a month. Choose it below to turn on ${MODULE_LABELS[result.module]}.`
              : `Choose ${result.requiredPlanLabel} below to turn on ${MODULE_LABELS[result.module]}.`}
          </p>
        </div>
      )}

      {result && !result.ok && !("needsUpgrade" in result) && (
        <p role="alert" className="border-t border-[var(--line)] px-4 py-3 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">{result.error}</p>
      )}

      {!canEdit && (
        <p className="border-t border-[var(--line)] px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          Only an admin can turn modules on or off.
        </p>
      )}
    </div>
  );
}
