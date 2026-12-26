import { getAiSettings, getPlatformSettings } from "@/lib/platform-settings";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { PesapalSettingsForm } from "@/components/platform/PesapalSettingsForm";
import { ATSmsPlatformSettingsForm } from "@/components/platform/ATSmsPlatformSettingsForm";
import { AnthropicSettingsForm } from "@/components/platform/AnthropicSettingsForm";
import { getStoredIpnId, ipnSettingKey } from "@/lib/pesapal";
import { getEffectivePlanPrices, priceForCycle } from "@/lib/plan-prices";
import { Suspense } from "react";
import { LeftoverFiles } from "@/components/platform/LeftoverFiles";
import { Panel, platformSelectClass } from "@/components/platform/Panel";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { tradeReleases } from "@/lib/trades/release";
import { ShopMessagesPanel } from "@/components/platform/ShopMessagesPanel";
import { decideTradeLearningAction, sendPlannedWorkAction, setNewTradeStatusAction, setShopMessageAction, setTradeReleaseAction } from "./actions";
import { learningsByTrade } from "@/lib/trades/trade-learning-server";
import { describeSuggestion } from "@/lib/trades/trade-learning";
import { listNewTrades } from "@/lib/trades/new-trade-server";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { planLabel } from "@/lib/plan-labels";
import { formatMoney } from "@/lib/currency";

export const dynamic = "force-dynamic";

export default async function PlatformSettingsPage({ searchParams }: { searchParams: Promise<{ files?: string }> }) {
  await requirePlatformAdmin();
  const { files } = await searchParams;
  const planPrices = await getEffectivePlanPrices();
  const trades = await tradeReleases();
  const newTrades = await listNewTrades().catch(() => []);
  const learned = await learningsByTrade().catch(() => new Map<string, { waiting: never[]; applied: number }>());

  // The IPN id is read through getStoredIpnId so the page shows the one that
  // applies to the current environment, not a sandbox id while running live.
  const ipnKey = ipnSettingKey();
  const [stored, ipnId] = await Promise.all([
    getPlatformSettings([
      "PESAPAL_CONSUMER_KEY",
      "PESAPAL_CONSUMER_SECRET",
      ipnKey,
      "AT_API_KEY",
      "AT_USERNAME",
      "AT_SENDER_ID",
    ]),
    getStoredIpnId(),
  ]);

  const aiSettings = await getAiSettings();

  const platformSettings: Record<string, string | null> = {
    PESAPAL_CONSUMER_KEY: stored.PESAPAL_CONSUMER_KEY ?? null,
    PESAPAL_CONSUMER_SECRET: stored.PESAPAL_CONSUMER_SECRET ?? null,
    [ipnKey]: stored[ipnKey] ?? null,
    AT_API_KEY: stored.AT_API_KEY ?? null,
    AT_USERNAME: stored.AT_USERNAME ?? null,
    AT_SENDER_ID: stored.AT_SENDER_ID ?? null,
    ANTHROPIC_API_KEY: null,
    ANTHROPIC_GUIDE_MODEL: null,
    ANTHROPIC_COPILOT_MODEL: null,
  };

  const aiStored = {
    ANTHROPIC_API_KEY: aiSettings.apiKey,
    ANTHROPIC_GUIDE_MODEL: aiSettings.guideModel,
    ANTHROPIC_COPILOT_MODEL: aiSettings.copilotModel,
  };
  for (const key of Object.keys(aiStored) as Array<keyof typeof aiStored>) {
    platformSettings[key] = aiStored[key] ?? null;
  }

  const configured = {
    PESAPAL_CONSUMER_KEY: !!platformSettings.PESAPAL_CONSUMER_KEY || !!process.env.PESAPAL_CONSUMER_KEY,
    PESAPAL_CONSUMER_SECRET: !!platformSettings.PESAPAL_CONSUMER_SECRET || !!process.env.PESAPAL_CONSUMER_SECRET,
    PESAPAL_IPN_ID: !!ipnId,
    PESAPAL_CONSUMER_KEY_inDb: !!platformSettings.PESAPAL_CONSUMER_KEY,
    PESAPAL_CONSUMER_SECRET_inDb: !!platformSettings.PESAPAL_CONSUMER_SECRET,
    PESAPAL_IPN_ID_inDb: !!platformSettings[ipnKey],
  };

  const atConfigured = {
    AT_API_KEY: !!platformSettings.AT_API_KEY || !!process.env.AT_API_KEY,
    AT_USERNAME: !!platformSettings.AT_USERNAME || !!process.env.AT_USERNAME,
    AT_SENDER_ID: !!platformSettings.AT_SENDER_ID || !!process.env.AT_SENDER_ID,
    AT_API_KEY_inDb: !!platformSettings.AT_API_KEY,
    AT_USERNAME_inDb: !!platformSettings.AT_USERNAME,
    AT_SENDER_ID_inDb: !!platformSettings.AT_SENDER_ID,
  };

  const aiFormConfigured = {
    apiKey: !!aiStored.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_API_KEY,
    apiKeyInDb: !!aiStored.ANTHROPIC_API_KEY,
    guideModel: aiStored.ANTHROPIC_GUIDE_MODEL ?? "",
    guideModelInDb: !!aiStored.ANTHROPIC_GUIDE_MODEL,
    copilotModel: aiStored.ANTHROPIC_COPILOT_MODEL ?? "",
    copilotModelInDb: !!aiStored.ANTHROPIC_COPILOT_MODEL,
  };

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const webhookUrl = `${baseUrl}/api/webhooks/pesapal`;

  return (
    <div className="space-y-4">
      <PesapalSettingsForm configured={configured} webhookUrl={webhookUrl} ipnId={ipnId} ipnKey={ipnKey} live={process.env.PESAPAL_ENV === "production"} />

      <ATSmsPlatformSettingsForm configured={atConfigured} />

      <AnthropicSettingsForm configured={aiFormConfigured} />

      <ShopMessagesPanel setMessage={setShopMessageAction} sendPlannedWork={sendPlannedWorkAction} />

      <Panel id="trades" title="Trades" description="Hidden: nobody can pick it. Pilot: only this console gives it to a business. Live: offered to everyone at sign up." flush>
        <DataTable
          frameless
          rows={trades}
          getRowKey={(t) => t.template.key}
          columns={[
            { key: "trade", header: "Trade", className: "font-semibold text-[var(--ink)]", cell: (t) => t.template.name },
            {
              key: "release",
              header: "Setting",
              align: "right",
              cell: (t) =>
                t.template.key === "repair" ? (
                  <span className="text-[0.8125rem] text-[var(--ink-muted)]">Always live</span>
                ) : (
                  <form action={setTradeReleaseAction} className="flex items-center justify-end gap-2">
                    <input type="hidden" name="trade" value={t.template.key} />
                    <select name="release" defaultValue={t.release} aria-label={`Setting for ${t.template.name}`} className={platformSelectClass}>
                      <option value="hidden">Hidden</option>
                      <option value="pilot">Pilot</option>
                      <option value="live">Live</option>
                    </select>
                    <SubmitButton variant="secondary">Save</SubmitButton>
                  </form>
                ),
            },
          ]}
        />
      </Panel>

      <Panel
        id="new-trades"
        title="New trades from sign up"
        description="Trades typed under Something else. Ask Duukar drafted their words from the closest trade. Hidden: reused for anyone who types something similar. Public: offered to everyone at sign up."
        flush
      >
        {newTrades.length === 0 ? (
          <p className="px-4 py-6 text-[0.8125rem] text-[var(--ink-muted)]">No new trades yet.</p>
        ) : (
          <DataTable
            frameless
            rows={newTrades}
            getRowKey={(t) => t.id}
            columns={[
              {
                key: "trade",
                header: "Trade",
                cell: (t) => (
                  <>
                  <details>
                    <summary className="cursor-pointer font-semibold text-[var(--ink)]">{t.name}</summary>
                    <div className="mt-2 space-y-1 text-[0.8125rem] text-[var(--ink-muted)]">
                      {t.synonyms.length ? <p>Also typed as: {t.synonyms.join(", ")}</p> : null}
                      {t.words ? (
                        <p>
                          Item: {t.words.words.item}, {t.words.words.items}. Worker: {t.words.words.worker}, {t.words.words.workers}. Invoice line: {t.words.lineWord}.
                        </p>
                      ) : null}
                      {t.stages ? <p>Stages: {t.stages.map((st) => st.label).join(", ")}</p> : <p>Stages could not be read.</p>}
                      {t.questions.length ? <p>Questions: {t.questions.join(", ")}</p> : null}
                      {t.words ? <p>Messages: “{t.words.messages.booked}” and “{t.words.messages.ready}”</p> : null}
                      {learned.get(t.id)?.applied ? <p>Learned from businesses: {learned.get(t.id)!.applied} change{learned.get(t.id)!.applied === 1 ? "" : "s"}.</p> : null}
                    </div>
                  </details>
                  {(learned.get(t.id)?.waiting ?? []).length > 0 ? (
                    <div className="mt-2 space-y-1.5">
                      <p className="text-[0.75rem] font-semibold text-[var(--ink)]">Changes businesses made, waiting for you</p>
                      {learned.get(t.id)!.waiting.map((w) => (
                        <form key={w.id} action={decideTradeLearningAction} className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                          <input type="hidden" name="learning" value={w.id} />
                          <span className="min-w-0 flex-1">
                            {describeSuggestion(w, t.words && t.stages ? { words: t.words, stages: t.stages, intakeFields: [] } : null)}
                            <span className="text-[var(--ink-muted)]"> · {w.orgCount} businesses</span>
                          </span>
                          <SubmitButton variant="secondary" name="decision" value="accept">Take in</SubmitButton>
                          <SubmitButton variant="secondary" name="decision" value="dismiss">Turn down</SubmitButton>
                        </form>
                      ))}
                    </div>
                  ) : null}
                  </>
                ),
              },
              { key: "base", header: "Starts from", cell: (t) => t.baseName },
              { key: "by", header: "Words by", cell: (t) => (t.draftedBy === "ai" ? "Ask Duukar" : "Closest trade") },
              { key: "uses", header: "Businesses", align: "right", className: "tabular-nums", cell: (t) => t.uses },
              {
                key: "status",
                header: "Setting",
                align: "right",
                cell: (t) => (
                  <form action={setNewTradeStatusAction} className="flex items-center justify-end gap-2">
                    <input type="hidden" name="profile" value={t.id} />
                    <select name="status" defaultValue={t.status} aria-label={`Setting for ${t.name}`} className={platformSelectClass}>
                      <option value="HIDDEN">Hidden</option>
                      <option value="PUBLIC">Public</option>
                    </select>
                    <SubmitButton variant="secondary">Save</SubmitButton>
                  </form>
                ),
              },
            ]}
          />
        )}
      </Panel>

      <Panel title="Plan prices" description="Changed only by a release." flush>
        <DataTable
          frameless
          rows={Object.keys(planPrices)}
          getRowKey={(plan) => plan}
          columns={[
            { key: "plan", header: "Plan", className: "font-semibold text-[var(--ink)]", cell: (plan) => planLabel(plan) },
            { key: "month", header: "A month", align: "right", className: "whitespace-nowrap tabular-nums", cell: (plan) => formatMoney(planPrices[plan]) },
            { key: "year", header: "A year", align: "right", className: "whitespace-nowrap tabular-nums", cell: (plan) => formatMoney(priceForCycle(planPrices[plan], "YEARLY")) },
          ]}
        />
      </Panel>

      <Panel title="Database" description="Whether the database matches this release, and which updates it has had.">
        <Button href="/api/admin/db-health" external target="_blank" rel="noopener" variant="secondary" size="sm">Check the database</Button>
      </Panel>

      <Panel id="files" title="Leftover photos" description="Files in storage that no job photo or logo uses.">
        {files ? (
          <Suspense fallback={<p role="status" className="text-[0.8125rem] text-[var(--ink-muted)]">Looking through storage…</p>}>
            <LeftoverFiles />
          </Suspense>
        ) : (
          <Button href="/platform/settings?files=1#files" variant="secondary" size="sm">Look for leftover photos</Button>
        )}
      </Panel>
    </div>
  );
}
