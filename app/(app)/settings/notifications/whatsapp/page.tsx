import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";

import { requireOrgSession } from "@/lib/org-context";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { whatsappConfigSummaryForOrg, whatsappHealthCheckForOrg } from "@/lib/notifications/whatsapp";
import { assessWhatsAppRenewal } from "@/lib/notifications/whatsapp-renewal";
import { getOrgWhatsAppConfig } from "@/lib/org-whatsapp-config";
import { WhatsAppConfigForm } from "@/components/settings/WhatsAppConfigForm";
import { WhatsAppConnectPanel } from "@/components/settings/WhatsAppConnectPanel";
import { WhatsAppTestPanel } from "@/components/settings/WhatsAppTestPanel";
import { CampaignTemplateForm } from "@/components/settings/CampaignTemplateForm";
import { SHORT_UPDATE_KINDS, offersShortUpdates, readShortUpdates, storedKinds } from "@/lib/notifications/short-updates";
import { ClientWhatsAppSwitch } from "@/components/settings/ClientWhatsAppSwitch";
import { TradeTemplatesCard } from "@/components/settings/TradeTemplatesCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";

export const dynamic = "force-dynamic";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

export default async function WhatsAppSettingsPage() {
  const { user, orgId } = await requireOrgSession();
  if (!pageAdmits("/settings/notifications/whatsapp", user)) redirect(COMMUNICATIONS_ROUTES.outbox);

  const [currentConfig, summary, renewal, orgFlags] = await Promise.all([
    getOrgWhatsAppConfig(orgId),
    whatsappConfigSummaryForOrg(orgId),
    assessWhatsAppRenewal(orgId),
    prisma.organization.findUnique({ where: { id: orgId }, select: { clientStatusWhatsApp: true, clientUpdateKinds: true, campaignWhatsAppTemplate: true, campaignWhatsAppTemplateLanguage: true, tradeKey: true, tradeWhatsAppTemplates: true } }),
  ]);
  const health = summary.configured ? await whatsappHealthCheckForOrg(orgId) : null;

  // Extract the extra fields that whatsappHealthCheck returns alongside { ok, error }
  const healthData = health as (typeof health & {
    display_phone_number?: string;
    verified_name?: string;
    code_verification_status?: string;
    quality_rating?: string;
  }) | null;

  const stats: { label: string; value: string }[] = [
    { label: "Business number", value: healthData?.display_phone_number ?? summary.businessNumber ?? "—" },
    { label: "Name clients see", value: healthData?.verified_name ?? "—" },
    { label: "Number checked by WhatsApp", value: healthData?.code_verification_status ?? "—" },
    { label: "Quality rating from WhatsApp", value: healthData?.quality_rating ?? "—" },
  ];

  const configForm = (
    <WhatsAppConfigForm
        orgId={orgId}
        current={
          currentConfig
            ? {
                businessNumber: currentConfig.businessNumber,
                phoneNumberId: currentConfig.phoneNumberId,
                businessAccountId: currentConfig.businessAccountId,
              }
            : null
        }
      />
  );

  return (
    <section className="max-w-3xl space-y-4">
      {/* Send-health / renewal banner: shows when Meta is rejecting sends, the
          token is dead, or the account needs payment/verification attention. */}
      {renewal.status !== "ok" && renewal.headline ? (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 ${
            renewal.status === "broken"
              ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          }`}
        >
          <p className="text-[0.8125rem] font-semibold">{renewal.headline}</p>
          {renewal.detail ? <p className="mt-1 text-[0.75rem] leading-relaxed opacity-90">{renewal.detail}</p> : null}
          {renewal.notReached.map((n) => (
            <p key={n.who} className="mt-1 text-[0.75rem] leading-relaxed [overflow-wrap:anywhere]">
              <span className="font-semibold">{n.who}:</span> {n.why}
            </p>
          ))}
          {renewal.sampleError ? (
            <p
              className="mono mt-2 truncate text-[0.75rem] opacity-80"
              title={renewal.sampleError}
            >
              Last error: {renewal.sampleError}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Not connected: the banner says so once and the form to connect comes
          next, not at the foot of the page (design review AJ2a). */}
      {summary.configured ? (
      <div className={cardClass}>
        <div className={`${cardHead} flex flex-wrap items-center justify-between gap-2`}>
          <span>WhatsApp account</span>
          {health?.ok ? (
            <StatusBadge tone="success" dot>Connected</StatusBadge>
          ) : (
            <StatusBadge tone="danger" dot>Not working</StatusBadge>
          )}
        </div>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">{s.label}</dt>
                <dd className="text-[0.8125rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{s.value}</dd>
              </div>
            ))}
          </dl>

          {health && !health.ok && (
            <p className="text-[0.8125rem] text-red-700 [overflow-wrap:anywhere] dark:text-red-400">
              <span className="font-semibold">WhatsApp said:</span> {health.error}
            </p>
          )}
        </div>
      </div>
      ) : configForm}

      <ClientWhatsAppSwitch
        enabled={orgFlags?.clientStatusWhatsApp ?? true}
        onlyNeeded={readShortUpdates(orgFlags?.clientUpdateKinds) !== null}
        kinds={offersShortUpdates(orgFlags?.tradeKey) ? SHORT_UPDATE_KINDS.map((k) => ({ key: k.key, label: k.label, note: k.note, on: storedKinds(orgFlags?.clientUpdateKinds)[k.key] })) : []}
      />

      {/* A business in a trade (lib/trades) submits its own trade's templates. */}
      {orgFlags?.tradeKey && orgFlags.tradeKey !== DEFAULT_TRADE_KEY ? <TradeTemplatesCard approved={orgFlags.tradeWhatsAppTemplates} /> : null}

      <CampaignTemplateForm name={orgFlags?.campaignWhatsAppTemplate ?? null} language={orgFlags?.campaignWhatsAppTemplateLanguage ?? null} />

      {summary.configured && renewal.offerConnect ? (
        <WhatsAppConnectPanel number={healthData?.display_phone_number ?? summary.businessNumber ?? ""} />
      ) : null}

      {/* Send test — only if connected */}
      {summary.configured ? (
        <WhatsAppTestPanel
          from={healthData?.display_phone_number ?? summary.businessNumber ?? ""}
          verifiedName={healthData?.verified_name ?? null}
        />
      ) : null}

      {summary.configured ? configForm : null}
    </section>
  );
}
