"use client";

import { useState, useTransition } from "react";

import { buttonClasses } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Modal, ModalHeader } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { createBranchAction, updateBranchAction } from "./actions";

type Branch = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
  isActive: boolean;
  _count: { users: number; jobs: number };
};

const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const fieldLabel = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const jobs = (count: number) => `${count} ${count === 1 ? "job" : "jobs"}`;

export function BranchList({ branches }: { branches: Branch[] }) {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = branches.find((b) => b.id === editingId);

  const badges = (b: Branch) => (
    <>
      {b.isDefault && <StatusBadge tone="accent">Main branch</StatusBadge>}
      {!b.isActive && <StatusBadge>Not in use</StatusBadge>}
    </>
  );
  const editButton = (b: Branch) => (
    <button
      type="button"
      onClick={() => { setEditingId(b.id); setCreating(false); }}
      className={buttonClasses("secondary", "sm")}
    >
      Edit
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => { setCreating(true); setEditingId(null); }}
          className={buttonClasses("primary", "md")}
        >
          Add branch
        </button>
      </div>

      <DataTable
        rows={branches}
        getRowKey={(b) => b.id}
        empty="No branches yet."
        actions={editButton}
        columns={[
          {
            key: "name",
            header: "Branch",
            cell: (b) => (
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{b.name}</span>
                  {badges(b)}
                </div>
                {b.address && <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{b.address}</p>}
              </div>
            ),
          },
          {
            key: "phone",
            header: "Phone",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (b) => b.phone ?? "—",
          },
          {
            key: "users",
            header: "People",
            align: "right",
            className: "tabular-nums",
            cell: (b) => b._count.users,
          },
          {
            key: "jobs",
            header: "Jobs",
            align: "right",
            className: "tabular-nums",
            cell: (b) => b._count.jobs,
          },
        ]}
        renderMobileCard={(b) => (
          <div className="space-y-1 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{b.name}</span>
                {badges(b)}
              </div>
              <div className="shrink-0">{editButton(b)}</div>
            </div>
            {b.address && <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{b.address}</p>}
            <p className="text-[0.75rem] text-[var(--ink-muted)]">
              {b.phone ? `${b.phone}, ` : ""}{people(b._count.users)}, {jobs(b._count.jobs)}
            </p>
          </div>
        )}
      />

      <Modal open={creating} onClose={() => setCreating(false)} size="md" ariaLabel="New branch">
        <ModalHeader title="New branch" onClose={() => setCreating(false)} />
        <BranchForm onDone={() => setCreating(false)} />
      </Modal>

      <Modal open={Boolean(editing)} onClose={() => setEditingId(null)} size="md" ariaLabel="Edit branch">
        <ModalHeader title="Edit branch" onClose={() => setEditingId(null)} />
        {editing ? <BranchForm key={editing.id} branch={editing} onDone={() => setEditingId(null)} /> : null}
      </Modal>
    </div>
  );
}

function BranchForm({
  branch,
  onDone,
}: {
  branch?: Branch;
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    if (branch) fd.set("id", branch.id);

    startTransition(async () => {
      const action = branch ? updateBranchAction : createBranchAction;
      const result = await action(fd);
      if (result.error) { setError(result.error); return; }
      onDone();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="f-name" className={fieldLabel}>
            Branch name <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
          </label>
          <input
            id="f-name"
            name="name"
            required
            defaultValue={branch?.name ?? ""}
            className={field}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="f-phone" className={fieldLabel}>Phone</label>
          <input id="f-phone"
            name="phone"
            defaultValue={branch?.phone ?? ""}
            className={field}
          />
        </div>
      </div>
      <div>
        <label htmlFor="f-address" className={fieldLabel}>Address</label>
        <textarea id="f-address"
          name="address"
          rows={2}
          defaultValue={branch?.address ?? ""}
          className={`${field} resize-none`}
        />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
          <input
            type="checkbox"
            name="isDefault"
            value="1"
            defaultChecked={branch?.isDefault ?? false}
            className="h-4 w-4 rounded border-[var(--line)] accent-[var(--accent)]"
          />
          Make this the main branch
        </label>
        {branch && (
          <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
            <input
              type="checkbox"
              name="isActive"
              value="1"
              defaultChecked={branch.isActive}
              className="h-4 w-4 rounded border-[var(--line)] accent-[var(--accent)]"
            />
            In use
          </label>
        )}
      </div>

      {error && <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
        <button type="button" onClick={onDone} className={buttonClasses("secondary", "md")}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={buttonClasses("primary", "md")}>
          {pending ? "Saving" : branch ? "Save branch" : "Add branch"}
        </button>
      </div>
    </form>
  );
}
