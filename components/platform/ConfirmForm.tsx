"use client";

import { submitAfterConfirm, useConfirm } from "@/components/shared/useConfirm";
import type { ButtonVariant } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";

/** A single button that does one thing, and asks before doing it. */
export function ConfirmForm({
  action,
  fields,
  label,
  variant = "danger",
  confirm,
}: {
  action: (formData: FormData) => void | Promise<void>;
  fields: Record<string, string>;
  label: string;
  variant?: ButtonVariant;
  confirm: { title: string; description: string; confirmLabel: string };
}) {
  const [ask, dialog] = useConfirm();
  return (
    <>
      <form action={action}>
        {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <SubmitButton
          variant={variant}
          onClick={submitAfterConfirm(ask, { ...confirm, variant: variant === "danger" ? "danger" : "default" })}
        >
          {label}
        </SubmitButton>
      </form>
      {dialog}
    </>
  );
}
