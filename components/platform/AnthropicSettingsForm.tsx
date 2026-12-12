"use client";

import { useActionState, useState, useTransition } from "react";
import { saveAnthropicSettingsAction, clearAnthropicKeyAction } from "@/app/(platform)/platform/settings/actions";

import { Panel, platformSelectClass } from "@/components/platform/Panel";
import { SubmitButton } from "@/components/ui/SubmitButton";

type Configured = {
  apiKey: boolean;
  apiKeyInDb: boolean;
  guideModel: string;
  guideModelInDb: boolean;
  copilotModel: string;
  copilotModelInDb: boolean;
};

type Props = { configured: Configured };

const FIELDS = [
  { name: "ANTHROPIC_API_KEY" as const, label: "API Key", type: "password", placeholder: "Enter API key", hint: "Platform-wide Anthropic API key for AI Guide and Business Copilot." },
  { name: "ANTHROPIC_GUIDE_MODEL" as const, label: "Guide Model", placeholder: "e.g., claude-3-5-sonnet-20241022", hint: "Model used by the AI Guide for repair diagnostics." },
  { name: "ANTHROPIC_COPILOT_MODEL" as const, label: "Copilot Model", placeholder: "e.g., claude-3-5-haiku-20241022", hint: "Model used by the Business Copilot for general queries." },
];

export function AnthropicSettingsForm({ configured }: Props) {
  const [saveState, saveAction, saving] = useActionState<{ ok: boolean; error?: string } | null, FormData>(
    saveAnthropicSettingsAction,
    null,
  );

  const [cleared, setCleared] = useState<{ key: string; ok: boolean; error?: string } | null>(null);
  const [clearPending, startClearTransition] = useTransition();
  const [clearingKey, setClearingKey] = useState<string | null>(null);
  const clearing = clearPending ? clearingKey : null;
  const startClear = (fn: () => Promise<void>) => startClearTransition(fn);

  const getValue = (name: string) => {
    if (name === "ANTHROPIC_API_KEY") return "";
    if (name === "ANTHROPIC_GUIDE_MODEL") return configured.guideModel;
    return configured.copilotModel;
  };

  const isConfigured = (name: string) => {
    if (name === "ANTHROPIC_API_KEY") return configured.apiKey;
    return getValue(name).length > 0;
  };

  const isInDb = (name: string) => {
    if (name === "ANTHROPIC_API_KEY") return configured.apiKeyInDb;
    if (name === "ANTHROPIC_GUIDE_MODEL") return configured.guideModelInDb;
    return configured.copilotModelInDb;
  };

  return (
    <Panel title="AI (Anthropic)" description="The account behind the AI guide and the business assistant.">
      <form action={saveAction} className="space-y-4">
        {FIELDS.map((f) => {
          const key = f.name as "ANTHROPIC_API_KEY" | "ANTHROPIC_GUIDE_MODEL" | "ANTHROPIC_COPILOT_MODEL";
          const configuredValue = isConfigured(key);
          const storedValue = isInDb(key);

          return (
            <div key={f.name}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] font-medium text-[var(--ink)]">{f.label}</span>
                <span
                  className={`text-[0.75rem] font-semibold ${configuredValue ? "text-emerald-700 dark:text-emerald-400" : "text-[var(--ink-muted)]"}`}
                >
                  {configuredValue ? (storedValue ? "Saved here" : "Set on the server") : "Not set"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  name={f.name}
                  aria-label={f.label}
                  type={f.type ?? "text"}
                  autoComplete="off"
                  defaultValue={getValue(f.name)}
                  placeholder={configuredValue ? "Saved. Type here only to replace it" : f.placeholder}
                  className={`${platformSelectClass} flex-1`}
                />

                {storedValue && (
                  <button
                    type="button"
                    disabled={clearing === key}
                    onClick={() => {
                      setCleared(null);
                      setClearingKey(key);
                      startClear(async () => {
                        const data = new FormData();
                        data.set("key", key);
                        const res = await clearAnthropicKeyAction(null, data);
                        setCleared({ key, ok: res.ok, error: res.error });
                      });
                    }}
                    className="rounded-md px-2.5 py-2 text-[0.75rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400 transition-colors disabled:opacity-50"
                  >
                    {clearing === key ? "Clearing…" : "Clear"}
                  </button>
                )}
              </div>

              <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">{f.hint}</p>

              {cleared?.key === key && (
                <p className={`mt-1 text-[0.75rem] font-semibold ${cleared.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>
                  {cleared.ok ? "Cleared." : cleared.error ?? "Could not clear."}
                </p>
              )}
            </div>
          );
        })}

        {saveState && !saveState.ok && <p className="text-[0.75rem] text-red-600">{saveState.error ?? "Save failed"}</p>}
        {saveState?.ok && <p className="text-[0.75rem] text-emerald-700 dark:text-emerald-400">Saved.</p>}

        <p className="text-[0.75rem] text-[var(--ink-muted)]">
          Saved is not the same as working.{" "}
          <a href="/api/admin/ai-health" className="font-semibold text-[var(--accent)] underline underline-offset-2">
            Check these credentials against Anthropic
          </a>
          . It calls the API with a tiny request, sends nothing, and costs nothing.
        </p>

        <SubmitButton disabled={saving}>
          {saving ? "Saving…" : "Save AI settings"}
        </SubmitButton>
      </form>
    </Panel>
  );
}
