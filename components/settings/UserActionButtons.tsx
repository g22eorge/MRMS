"use client";

import clsx from "clsx";
import { useFormStatus } from "react-dom";

type SubmitActionButtonProps = {
  idleLabel: string;
  pendingLabel: string;
  className?: string;
};

export function SubmitActionButton({ idleLabel, pendingLabel, className }: SubmitActionButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} className={clsx(className)}>
      {pending ? pendingLabel : idleLabel}
    </button>
  );
}
