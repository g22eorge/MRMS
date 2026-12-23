"use client";

import { useEffect, useState } from "react";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { clientDisplayName } from "@/lib/client-name";

type Found = { id: string; fullName: string; phone: string; organization: string | null };

/** Who is buying: found by name or phone, or added on the spot. */
export function SaleClientBox({ saleId, client, action, fieldClass, canChange }: {
  saleId: string;
  client: { name: string; phone: string | null; note: string | null } | null;
  action: (formData: FormData) => Promise<void>;
  fieldClass: string;
  canChange: boolean;
}) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [found, setFound] = useState<{ query: string; clients: Found[] } | null>(null);
  const query = text.trim();
  const label = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

  useEffect(() => {
    if (query.length < 2 || adding) return;
    const wait = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/clients/lookup?${new URLSearchParams({ q: query })}`, { signal: wait.signal })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("search failed"))))
        .then((data: { clients: Found[] }) => setFound({ query, clients: data.clients }))
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(timer);
      wait.abort();
    };
  }, [query, adding]);

  if (client) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{client.name}</p>
          <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{[client.phone, client.note].filter(Boolean).join(", ")}</p>
        </div>
        {canChange ? (
          <form action={action}>
            <input type="hidden" name="saleId" value={saleId} />
            <SubmitButton size="sm" variant="ghost" pendingLabel="Removing…">Remove</SubmitButton>
          </form>
        ) : null}
      </div>
    );
  }
  if (!canChange) return <p className="px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)]">Walk-in</p>;

  return (
    <form action={action} className="space-y-2 p-3">
      <input type="hidden" name="saleId" value={saleId} />
      {adding ? (
        <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
          <div>
            <label htmlFor="sale-client-name" className={label}>Name</label>
            <input id="sale-client-name" name="fullName" required minLength={2} defaultValue={query} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="sale-client-phone" className={label}>Phone</label>
            <input id="sale-client-phone" name="phone" type="tel" required minLength={4} autoFocus className={fieldClass} />
          </div>
          <SubmitButton size="sm" variant="secondary" pendingLabel="Adding…">Add client</SubmitButton>
          <button type="button" onClick={() => setAdding(false)} className="!px-2 !py-1.5 text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Cancel</button>
        </div>
      ) : (
        <>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            aria-label="Client"
            placeholder="Name, phone or company"
            autoComplete="off"
            className={fieldClass}
          />
          {found && found.query === query ? (
            <div className="divide-y divide-[var(--line)] overflow-hidden rounded-lg border border-[var(--line)]">
              {found.clients.map((c) => (
                <button key={c.id} type="submit" name="clientId" value={c.id} className="block w-full !px-3 !py-2 text-left transition hover:bg-[var(--panel-strong)]">
                  <span className="block truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{clientDisplayName(c)}</span>
                  <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">{c.phone}</span>
                </button>
              ))}
              <button type="button" onClick={() => setAdding(true)} className="block w-full !px-3 !py-2 text-left text-[0.8125rem] font-semibold text-[var(--accent)] transition hover:bg-[var(--panel-strong)]">
                Add a new client called &ldquo;{query}&rdquo;
              </button>
            </div>
          ) : null}
        </>
      )}
    </form>
  );
}
