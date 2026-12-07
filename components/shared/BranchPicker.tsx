"use client";

import { useRouter } from "next/navigation";

/**
 * The branch a page's figures cover, for someone who sees every branch
 * (ADR-012). Choosing one reloads the page with `?branch=<id>`, keeping the
 * other parameters; "All branches" takes it away. The server checks the id.
 */
export function BranchPicker({
  options,
  value,
  className = "",
}: {
  options: Array<{ id: string; name: string }>;
  value: string | null;
  className?: string;
}) {
  const router = useRouter();
  return (
    <select
      aria-label="Branch"
      value={value ?? ""}
      onChange={(event) => {
        const next = new URLSearchParams(window.location.search);
        if (event.target.value) next.set("branch", event.target.value);
        else next.delete("branch");
        const query = next.toString();
        router.push(`${window.location.pathname}${query ? `?${query}` : ""}`);
      }}
      className={`h-9 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 max-sm:h-10 ${className}`}
    >
      <option value="">All branches</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </select>
  );
}

/** For someone limited to a branch: which branch the figures cover. */
export function BranchNote({ name, className = "" }: { name: string; className?: string }) {
  return <p className={`text-[0.75rem] text-[var(--ink-muted)] ${className}`}>Branch: {name}</p>;
}
