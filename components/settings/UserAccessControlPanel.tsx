"use client";

import { useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

type RoleOption = {
  value: string;
  label: string;
  description: string;
};

type PermissionOption = {
  key: string;
  group: string;
  action: string;
  label: string;
  description: string;
  permission?: string;
  mutable: boolean;
};

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
      disabled={pending}
    >
      {pending ? "Saving" : "Save role"}
    </button>
  );
}

type Props = {
  userId: string;
  queryText: string;
  initialRole: string;
  initialPermissions: string[];
  roleOptions: RoleOption[];
  roleDefaultPermissions: Record<string, string[]>;
  roleDefaultCapabilities: Record<string, string[]>;
  permissions: PermissionOption[];
  saveAction: (formData: FormData) => Promise<void>;
};

export function UserAccessControlPanel({
  userId,
  queryText,
  initialRole,
  initialPermissions,
  roleOptions,
  roleDefaultPermissions,
  saveAction,
}: Props) {
  const [role, setRole] = useState(initialRole || "OPS");
  // The role is self-sufficient: it fully defines this user's permissions.
  const [selectedPermissions, setSelectedPermissions] = useState<Set<string>>(
    () => new Set(initialPermissions),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  const uniqueRoleOptions = useMemo(() => {
    const seen = new Set<string>();
    return roleOptions.filter((option) => {
      if (!option.value || seen.has(option.value)) return false;
      seen.add(option.value);
      return true;
    });
  }, [roleOptions]);

  return (
    <>
    <ConfirmDialog
      open={confirmOpen}
      title="Change what this person can do?"
      description="The new role applies from the next thing they do."
      confirmLabel="Save role"
      onCancel={() => setConfirmOpen(false)}
      onConfirm={() => {
        setConfirmOpen(false);
        formRef.current?.requestSubmit();
      }}
    />
    <form
      ref={formRef}
      action={saveAction}
      className="space-y-3"
      onSubmit={(event) => {
        const changedRole = role !== initialRole;
        const next = Array.from(selectedPermissions).sort().join("|");
        const prev = [...initialPermissions].sort().join("|");
        const changedPermissions = next !== prev;
        if ((changedRole || changedPermissions) && !confirmOpen) {
          event.preventDefault();
          setConfirmOpen(true);
        }
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="q" value={queryText ?? ""} />
      <input type="hidden" name="role" value={role} />

      <div className="space-y-1">
        <label htmlFor="role-select" className="block text-[0.8125rem] font-medium text-[var(--ink)]">Role</label>
        <select
          id="role-select"
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
            setSelectedPermissions(new Set(roleDefaultPermissions[event.target.value] ?? []));
          }}
          className="w-full max-w-xs rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
        >
          {uniqueRoleOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          {uniqueRoleOptions.find((option) => option.value === role)?.description ?? "The role sets what this person can do."}
        </p>
      </div>

      {/* The role fully defines access; its default permissions submit with the form. */}
      {Array.from(selectedPermissions).map((permission) => (
        <input key={permission} type="hidden" name="permissions" value={permission} />
      ))}

      <SaveButton />
    </form>
    </>
  );
}
