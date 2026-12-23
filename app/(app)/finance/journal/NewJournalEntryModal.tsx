"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { NewJournalEntryForm } from "@/components/finance/NewJournalEntryForm";

type Account = { id: string; code: string; name: string; type: string };

/** The list's main button, and the new-entry form it opens. */
export function NewJournalEntryModal({
  accounts,
  salaries,
  createEntry,
  triggerClassName,
}: {
  accounts: Account[];
  /** Whether to offer the ready-made salaries entry. */
  salaries: boolean;
  createEntry: (fd: FormData) => Promise<{ ok?: boolean; error?: string } | undefined | void>;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        New journal entry
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="xl" panelClassName="!max-w-4xl" ariaLabel="New journal entry">
        <ModalHeader title="New journal entry" onClose={() => setOpen(false)} />
        <NewJournalEntryForm
          accounts={accounts}
          salaries={salaries}
          createEntry={createEntry}
          onSaved={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      </Modal>
    </>
  );
}
