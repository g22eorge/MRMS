import { getAiSettings, getPlatformSettings } from "@/lib/platform-settings";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { PesapalSettingsForm } from "@/components/platform/PesapalSettingsForm";
import { ATSmsPlatformSettingsForm } from "@/components/platform/ATSmsPlatformSettingsForm";
import { AnthropicSettingsForm } from "@/components/platform/AnthropicSettingsForm";
import { getStoredIpnId, ipnSettingKey } from "@/lib/pesapal";
import { getEffectivePlanPrices } from "@/lib/plan-prices";
import { planLabel } from "@/lib/plan-labels";
import { formatMoney } from "@/lib/currency";

export const dynamic = "force-dynamic";

export default async function PlatformSettingsPage() {
  await requirePlatformAdmin();
  const planPrices = await getEffectivePlanPrices();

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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--ink)]">Platform Settings</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Configure platform-wide integrations. Values saved here override environment variables.
        </p>
      </div>

      <PesapalSettingsForm configured={configured} webhookUrl={webhookUrl} ipnId={ipnId} ipnKey={ipnKey} />

      <ATSmsPlatformSettingsForm configured={atConfigured} />

      <AnthropicSettingsForm configured={aiFormConfigured} />

      {/* Pricing reference */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5">
        <p className="mb-3 text-[0.75rem] font-bold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Subscription Pricing (UGX)</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.keys(planPrices).map((plan) => (
            <div key={plan} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-4 py-3">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">{planLabel(plan)}</p>
              <p className="mt-0.5 mono text-sm font-semibold text-[var(--ink)]">{formatMoney(planPrices[plan])} / month</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[var(--ink-muted)]">
          These are the prices quoted and charged everywhere. The defaults are in <code className="mono">lib/plan-price-table.ts</code>.
        </p>
      </div>

      {/* Environment */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5">
        <p className="mb-2 text-[0.75rem] font-bold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Environment</p>
        <div className="flex items-center gap-2">
          <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
            process.env.PESAPAL_ENV === "production"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          }`}>
            {process.env.PESAPAL_ENV === "production" ? "Production" : "Sandbox"}
          </span>
          <p className="text-xs text-[var(--ink-muted)]">
            Set <code className="mono">PESAPAL_ENV=production</code> in env vars to switch to live payments.
          </p>
        </div>
      </div>
    </div>
  );
}
