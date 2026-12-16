"use client";

import { useMemo, useState } from "react";

import type { ClientPickerOption, NewClientFields } from "@/lib/forms/line-items";
import { clientContactName, clientDisplayName } from "@/lib/client-name";

type CustomerPickerProps = {
  clients: ClientPickerOption[];
  mode: "existing" | "new";
  onModeChange: (mode: "existing" | "new") => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedClientId: string;
  onSelectClient: (clientId: string) => void;
  newClient: NewClientFields;
  onNewClientChange: (patch: Partial<NewClientFields>) => void;
};

export function CustomerPicker({
  clients,
  mode,
  onModeChange,
  query,
  onQueryChange,
  selectedClientId,
  onSelectClient,
  newClient,
  onNewClientChange,
}: CustomerPickerProps) {
  const filteredClients = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const rows = normalized
      ? clients.filter((client) =>
          [client.fullName, client.phone, client.email, client.organization, client.address]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(normalized),
        )
      : clients;
    return rows.slice(0, 8);
  }, [clients, query]);

  const selectedClient = clients.find((client) => client.id === selectedClientId) ?? null;

  return (
    <section>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <p className="text-[0.75rem] font-medium text-[var(--ink-muted)]">Customer<span className="text-red-600 dark:text-red-400" aria-hidden> *</span></p>
        {(selectedClient || mode === "new") ? (
          <button
            type="button"
            onClick={() => { onSelectClient(""); onModeChange("existing"); }}
            className="text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            Change
          </button>
        ) : null}
      </div>

      {selectedClient ? (
        /* Chosen existing client */
        <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
          <p className="truncate text-[0.8125rem] font-bold text-[var(--ink)]">{clientDisplayName(selectedClient)}</p>
          <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">
            {[selectedClient.phone, selectedClient.email, selectedClient.organization].filter(Boolean).join(" - ") || "Client record"}
          </p>
        </div>
      ) : mode === "new" ? (
        /* Creating a new client — name prefilled from what was typed */
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--line)] p-3 sm:grid-cols-2">
          {(
            [
              ["fullName", "Name", true, ""],
              ["phone", "Phone", true, ""],
              ["email", "Email", false, ""],
              ["organization", "Company", false, ""],
              ["address", "Address", false, "sm:col-span-2"],
            ] as const
          ).map(([field, name, required, span]) => (
            <label key={field} className={`block text-[0.75rem] font-medium text-[var(--ink-muted)] ${span}`}>
              {name}{required ? <span className="text-red-600 dark:text-red-400" aria-hidden> *</span> : null}
              <input
                value={newClient[field]}
                onChange={(event) => onNewClientChange({ [field]: event.target.value })}
                className="mt-1 w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
              />
            </label>
          ))}
        </div>
      ) : (
        /* Smart search — one field for existing OR new */
        <div className="space-y-2">
          <input aria-label="Customer"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Name, phone or company"
            autoComplete="off"
            className="w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
          />
          {query.trim() ? (
            <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
              {filteredClients.map((client) => (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => onSelectClient(client.id)}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-left transition hover:border-[var(--accent)]/40"
                >
                  <span className="block truncate text-[0.8125rem] font-bold text-[var(--ink)]">{clientDisplayName(client)}</span>
                  <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">
                    {[clientContactName(client), client.phone, client.email].filter(Boolean).join(" - ") || "Client record"}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => { onSelectClient(""); onNewClientChange({ fullName: query.trim() }); onModeChange("new"); }}
                className="flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--line)] px-3 py-2 text-left transition hover:bg-[var(--panel-strong)]"
              >
                <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-[var(--ink)]">
                  Add a new client called <span className="text-[var(--ink-muted)]">&ldquo;{query.trim()}&rdquo;</span>
                </span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

export function useCustomerPicker(clients: ClientPickerOption[]) {
  const [mode, setMode] = useState<"existing" | "new">(clients.length ? "existing" : "new");
  const [query, setQuery] = useState("");
  const [selectedClientId, setSelectedClientId] = useState("");
  const [newClient, setNewClient] = useState<NewClientFields>({
    fullName: "",
    phone: "",
    email: "",
    organization: "",
    address: "",
  });

  const selectedClient = clients.find((client) => client.id === selectedClientId) ?? null;

  return {
    mode,
    setMode,
    query,
    setQuery,
    selectedClientId,
    setSelectedClientId,
    newClient,
    setNewClient,
    selectedClient,
    patchNewClient: (patch: Partial<NewClientFields>) => setNewClient((prev) => ({ ...prev, ...patch })),
  };
}
