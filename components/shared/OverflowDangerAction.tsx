"use client";

import { useRef } from "react";

import { MenuDestructiveRow, RowActionsMenu } from "./RowActionsMenu";
import { useConfirm } from "./useConfirm";

/**
 * A record's destructive action, where DESIGN.md says it lives: inside the ⋮
 * menu, never loose on the page, and never without an "are you sure?".
 */
export function OverflowDangerAction({
  label,
  action,
  fields = {},
  confirm,
  menuLabel = "More actions",
}: {
  /** The words in the menu, e.g. "Delete sale". */
  label: string;
  action: (formData: FormData) => void | Promise<void>;
  /** Hidden values sent with the action. */
  fields?: Record<string, string>;
  confirm: { title: string; description: string; confirmLabel: string };
  menuLabel?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [ask, dialog] = useConfirm();

  return (
    <>
      <form ref={form} action={action} hidden>
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
      </form>
      <RowActionsMenu label={menuLabel}>
        <MenuDestructiveRow>
          <button
            type="button"
            className="w-full rounded-md px-1 py-1.5 text-left text-[0.8125rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
            onClick={async () => {
              if (await ask({ ...confirm, variant: "danger" })) form.current?.requestSubmit();
            }}
          >
            {label}
          </button>
        </MenuDestructiveRow>
      </RowActionsMenu>
      {dialog}
    </>
  );
}
