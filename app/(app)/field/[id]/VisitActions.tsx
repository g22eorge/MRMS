"use client";

import { useConfirm } from "@/components/shared/useConfirm";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { useState, useTransition } from "react";
import type { FieldVisitStatus } from "@prisma/client";

import { updateVisitStatus, recordSignoff } from "../actions";

type Props = {
  visitId: string;
  status: FieldVisitStatus;
  isManager: boolean;
  isFieldTech: boolean;
  /** Collection and delivery name the person handing over or receiving the device. */
  visitType?: string;
  /**
   * Which piece of the record page this is: the one main button in the top
   * bar, the More menu beside it, or the sign-off form in the page body.
   */
  part: "primary" | "overflow" | "signoff";
};

const SIGNOFF_FORM_ID = "visit-signoff";

const STATUS_DONE: Partial<Record<FieldVisitStatus, string>> = {
  EN_ROUTE: "Marked on the way.",
  ARRIVED: "Marked arrived.",
  CANCELLED: "Visit cancelled.",
};

export function VisitActions({ visitId, status, isManager, isFieldTech, visitType, part }: Props) {
  const signoffLabel = visitType === "COLLECTION" ? "Device handed over by" : visitType === "DELIVERY" ? "Device received by" : "Name of the person signing off";
  const [ask, dialog] = useConfirm();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [signoffName, setSignoffName] = useState("");
  const [outcomeNotes, setOutcomeNotes] = useState("");

  function act(fn: () => Promise<void>, successMsg?: string) {
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      try {
        await fn();
        if (successMsg) setSuccess(successMsg);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
      }
    });
  }

  function handleStatusUpdate(newStatus: FieldVisitStatus) {
    act(() => updateVisitStatus(visitId, newStatus), STATUS_DONE[newStatus] ?? "Saved.");
  }

  function handleSignoffSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending) return;
    if (!signoffName.trim()) {
      setError("Type the name of the person signing off.");
      return;
    }
    act(
      () => recordSignoff(visitId, { signoffName: signoffName.trim(), outcomeNotes: outcomeNotes || undefined }),
      "Visit completed and signed off.",
    );
  }

  const canMove = isFieldTech || isManager;
  const primaryClass = "btn-premium inline-flex items-center rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold disabled:opacity-50";
  const note = error ? (
    <span role="alert" className="text-[0.75rem] font-medium text-red-600 dark:text-red-400">{error}</span>
  ) : success ? (
    <span role="status" className="text-[0.75rem] text-[var(--ink-muted)]">{success}</span>
  ) : null;

  // The one main button, in the bar at the top of the record.
  if (part === "primary") {
    return (
      <>
        {note}
        {status === "SCHEDULED" && canMove && (
          <button type="button" onClick={() => handleStatusUpdate("EN_ROUTE")} disabled={isPending} className={primaryClass}>
            {isPending ? "Saving…" : "Mark on the way"}
          </button>
        )}
        {status === "EN_ROUTE" && canMove && (
          <button type="button" onClick={() => handleStatusUpdate("ARRIVED")} disabled={isPending} className={primaryClass}>
            {isPending ? "Saving…" : "Mark arrived"}
          </button>
        )}
        {/* On a laptop the bar's button sends the sign-off form below; a phone
            has the same button under the form, where the thumb already is. */}
        {status === "ARRIVED" && canMove && (
          <button type="submit" form={SIGNOFF_FORM_ID} className={`${primaryClass} hidden lg:inline-flex`}>
            Complete visit
          </button>
        )}
      </>
    );
  }

  // Rare and destructive: the More menu.
  if (part === "overflow") {
    if (!(isManager && (status === "SCHEDULED" || status === "EN_ROUTE" || status === "ARRIVED"))) return null;
    return (
      <>
        {dialog}
        {note}
        <RowActionsMenu label="More actions">
          <MenuDestructiveRow>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isPending) return;
                if (await ask({ title: "Cancel this visit?", description: "The visit is marked cancelled and the technician is no longer expected. This cannot be undone.", confirmLabel: "Cancel visit", variant: "danger" })) handleStatusUpdate("CANCELLED");
              }}
            >
              <MenuActionButton icon="delete" tone="danger">Cancel visit</MenuActionButton>
            </form>
          </MenuDestructiveRow>
        </RowActionsMenu>
      </>
    );
  }

  // The sign-off form, shown once the technician has arrived.
  if (!(status === "ARRIVED" && canMove)) return null;
  const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
  const boxClass = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40";
  return (
    <form id={SIGNOFF_FORM_ID} onSubmit={handleSignoffSubmit} className="space-y-4">
      {error && (
        <div role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-600 dark:text-red-400">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink)]">
          {success}
        </div>
      )}
      <div>
        <label htmlFor="visit-signoff-name" className={labelClass}>
          {signoffLabel} <span className="text-red-500">*</span>
        </label>
        <input
          id="visit-signoff-name"
          type="text"
          value={signoffName}
          onChange={(e) => setSignoffName(e.target.value)}
          required
          className={boxClass}
        />
      </div>
      <div>
        <label htmlFor="visit-signoff-notes" className={labelClass}>
          What was done, and anything that went wrong
        </label>
        <textarea
          id="visit-signoff-notes"
          value={outcomeNotes}
          onChange={(e) => setOutcomeNotes(e.target.value)}
          rows={3}
          className={`${boxClass} resize-none`}
        />
      </div>
      <button type="submit" disabled={isPending} className={`${primaryClass} lg:hidden`}>
        {isPending ? "Saving…" : "Complete visit"}
      </button>
    </form>
  );
}
