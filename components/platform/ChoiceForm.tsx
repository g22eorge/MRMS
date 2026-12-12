"use client";

import { useState } from "react";

import { platformLabelClass, platformSelectClass } from "@/components/platform/Panel";
import { submitAfterConfirm, useConfirm } from "@/components/shared/useConfirm";
import { SubmitButton } from "@/components/ui/SubmitButton";

export type Choice = {
  value: string;
  label: string;
  /** What choosing this does to the business, asked before it happens. */
  confirm?: string;
  danger?: boolean;
  /** Why this cannot be chosen now. Said under the field, and the button stays off. */
  refused?: string;
};

/**
 * One choice about a business, with a button that applies it. Saving a choice
 * that changes what the customer can do asks first, in words about that choice.
 * With `current`, the button stays off until something else is chosen.
 */
export function ChoiceForm({
  action,
  orgId,
  name,
  label,
  choices,
  current,
  submitLabel,
  confirmTitle,
}: {
  action: (formData: FormData) => void | Promise<void>;
  orgId: string;
  name: string;
  label: string;
  choices: Choice[];
  current?: string;
  submitLabel: string;
  confirmTitle?: string;
}) {
  const [value, setValue] = useState(current ?? choices[0]?.value ?? "");
  const [ask, dialog] = useConfirm();
  const chosen = choices.find((choice) => choice.value === value);
  const unchanged = current !== undefined && value === current;

  return (
    <>
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="orgId" value={orgId} />
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <label htmlFor={`choice-${name}`} className={platformLabelClass}>{label}</label>
          <select id={`choice-${name}`} name={name} value={value} onChange={(e) => setValue(e.target.value)} className={`${platformSelectClass} w-full`}>
            {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
        </div>
        <SubmitButton
          variant="secondary"
          disabled={unchanged || Boolean(chosen?.refused)}
          onClick={submitAfterConfirm(
            ask,
            {
              title: confirmTitle ?? submitLabel,
              description: chosen?.confirm ?? "",
              confirmLabel: submitLabel,
              variant: chosen?.danger ? "danger" : "default",
            },
            () => Boolean(chosen?.confirm),
          )}
        >
          {submitLabel}
        </SubmitButton>
        {chosen?.refused && !unchanged ? <p role="status" className="w-full text-[0.75rem] text-[var(--ink-muted)]">{chosen.refused}</p> : null}
      </form>
      {dialog}
    </>
  );
}
