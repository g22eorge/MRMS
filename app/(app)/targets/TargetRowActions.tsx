"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { RowActionsMenu, MenuActionItem, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { useConfirm } from "@/components/shared/useConfirm";

import { changeTarget, deleteTarget } from "./actions";

type Props = {
  id: string;
  /** "Aisha, Revenue, December 2026": what the dialog and the question name. */
  name: string;
  targetValue: number;
  notes: string | null;
  /** "Money, in UGX" or "A count": what the figure is. */
  valueHint: string;
};

const field =
  "input-base w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

// Change or remove one target. Who it is for, what it measures and its period
// stay as they are: a different one of those is a new target.
export function TargetRowActions({ id, name, targetValue, notes, valueHint }: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(targetValue));
  const [note, setNote] = useState(notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [ask, confirmDialog] = useConfirm();

  function openChange() {
    setValue(String(targetValue));
    setNote(notes ?? "");
    setError(null);
    setOpen(true);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseFloat(value);
    if (!Number.isFinite(n) || n <= 0) {
      setError("Enter a target above zero.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await changeTarget(id, { targetValue: n, notes: note });
        setOpen(false);
        toast.success("Target changed.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "The target could not be changed. Try again.");
      }
    });
  }

  async function remove() {
    const yes = await ask({
      title: "Remove this target?",
      description: `${name}. The sales and jobs it counted are not touched; only the target goes.`,
      confirmLabel: "Remove target",
      variant: "danger",
    });
    if (!yes) return;
    startTransition(async () => {
      try {
        await deleteTarget(id);
        toast.success("Target removed.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "The target could not be removed. Try again.");
      }
    });
  }

  return (
    <>
      <RowActionsMenu label={`Actions for ${name}`} size="compact">
        <div className="py-1">
          <MenuActionItem icon="edit" onSelect={openChange}>Change target</MenuActionItem>
        </div>
        <MenuDestructiveRow>
          <MenuActionItem icon="delete" tone="danger" onSelect={remove}>Remove target</MenuActionItem>
        </MenuDestructiveRow>
      </RowActionsMenu>
      {confirmDialog}

      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="Change target">
        <ModalHeader title="Change target" onClose={() => setOpen(false)} />
        <form onSubmit={save} className="flex flex-col gap-3 p-4">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">{name}</p>
          {error ? (
            <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          ) : null}
          <div>
            <label htmlFor={`t-value-${id}`} className={label}>Target to reach</label>
            <input
              id={`t-value-${id}`}
              type="number"
              min="0"
              step="any"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={`${field} text-right tabular-nums`}
              required
              autoFocus
            />
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">{valueHint}</p>
          </div>
          <div>
            <label htmlFor={`t-notes-${id}`} className={label}>Notes</label>
            <textarea id={`t-notes-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={`${field} resize-none`} />
          </div>
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-lg border border-[var(--line)] py-2 text-sm font-medium text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <button type="submit" disabled={isPending} className="btn-premium flex-1 rounded-lg py-2 text-sm font-semibold disabled:opacity-60">
              {isPending ? "Saving…" : "Save target"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
