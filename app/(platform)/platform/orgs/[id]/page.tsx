import Link from "next/link";
import { notFound } from "next/navigation";

import { ChoiceForm, type Choice } from "@/components/platform/ChoiceForm";
import { consoleMayAssign, tradeReleases } from "@/lib/trades/release";
import { ConfirmForm } from "@/components/platform/ConfirmForm";
import { ModuleAccessForm } from "@/components/platform/ModuleAccessForm";
import { Fact, Panel, platformLabelClass, platformSelectClass } from "@/components/platform/Panel";
import { PartTabs } from "@/components/platform/PartTabs";
import { SwapAddress } from "@/components/routing/SwapAddress";
import { UserPasswordResetForm } from "@/components/settings/UserPasswordResetForm";
import { FoldSection } from "@/components/shared/FoldSection";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor } from "@/components/ui/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { getOrgAccess } from "@/lib/billing-access";
import { getBillingEventsByOrg } from "@/lib/billing-events";
import { SUPPORTED_CURRENCIES, currencyLabel, formatMoney, isSupportedCurrency, normalizeCurrency } from "@/lib/currency";
import { homeCurrencyChangeImpact } from "@/lib/currency/home-currency-change";
import { formatEATMediumDate } from "@/lib/date-eat";
import { enumLabel } from "@/lib/labels";
import { modulesOnFree } from "@/lib/billing/free-plan";
import { ALL_MODULES, MODULE_LABELS } from "@/lib/module-access";
import { getSmsUsage, SMS_PLAN_QUOTAS } from "@/lib/notifications/sms-quota";
import { getOrgWhatsAppConfig } from "@/lib/org-whatsapp-config";
import { heardFromLabel } from "@/lib/heard-from";
import { planLabel } from "@/lib/plan-labels";
import { PLAN_LIMITS, countDocumentsThisMonth, countJobsThisMonth, isNearLimit } from "@/lib/plan-limits";
import { plural } from "@/lib/plural";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { accessWords, planChangeWords, statusChangeWords, trialExtensionWords } from "@/lib/platform/change-words";
import { paymentResult } from "@/lib/platform/payment-words";
import {
  PLATFORM_ORG_TABS,
  PLATFORM_PLAN_TONE,
  PLATFORM_ROUTES,
  platformStatus,
  platformStatusLabel,
  PLATFORM_STATUS_TONE,
  platformOrgTab,
} from "@/lib/platform/routes";
import { canViewWorkspace } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";
import { COMMON_ZONES } from "@/lib/zoned-time";

import {
  changeOrgHomeCurrencyAction,
  extendTrialAction,
  purgeOrganisationAction,
  resetOrgAdminPasswordAction,
  setBillingStatusAction,
  setOrgModulesAction,
  setOrgSmsSenderAction,
  setOrgTimezoneAction,
  setOrgTradeAction,
  setPlanAction,
  startImpersonationAction,
  toggleOrgActive,
} from "../../actions";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

const PLANS = ["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"] as const;
const STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED"] as const;
const fmt = (date: Date | null) => (date ? formatEATMediumDate(date) : "—");

type Org = NonNullable<Awaited<ReturnType<typeof readOrg>>>;

/** The address may carry the business's short name in place of its id. */
function readOrg(ref: string) {
  return prisma.organization.findFirst({
    where: { OR: [{ slug: ref }, { id: ref }] },
    select: {
      id: true, name: true, slug: true, plan: true, billingStatus: true, isActive: true,
      deletionRequestedAt: true, timezone: true, baseCurrency: true, tradeKey: true,
      trialEndsAt: true, planRenewsAt: true, planCancelledAt: true,
      flwSubscriptionId: true, createdAt: true, heardFrom: true,
      _count: { select: { users: true, jobs: true } },
    },
  });
}

export default async function OrgDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; purgeError?: string; currencyError?: string; currencyChanged?: string }>;
}) {
  await requirePlatformAdmin();
  const { id: ref } = await params;
  const sp = await searchParams;
  const org = await readOrg(ref);
  if (!org) notFound();

  const tab = platformOrgTab(sp.tab);

  return (
    <div className="space-y-4">
      {org.slug && org.slug !== ref ? <SwapAddress from={ref} to={org.slug} /> : null}

      <PageHeader
        title={org.name}
        description={`/${org.slug}, joined ${fmt(org.createdAt)}`}
        actions={
          <>
            <span className="flex flex-wrap items-center gap-2 self-center">
              <StatusBadge tone={toneFor(PLATFORM_PLAN_TONE, org.plan)}>{planLabel(org.plan)}</StatusBadge>
              <StatusBadge tone={toneFor(PLATFORM_STATUS_TONE, platformStatus(org))}>{platformStatusLabel(org)}</StatusBadge>
              {org.isActive ? null : <StatusBadge tone="danger">Deactivated</StatusBadge>}
            </span>
            <Button href={PLATFORM_ROUTES.home} variant="secondary" size="sm">All businesses</Button>
          </>
        }
      />

      <PartTabs
        label={`Parts of ${org.name}`}
        tabs={PLATFORM_ORG_TABS.map(({ key, label }) => ({ href: PLATFORM_ROUTES.org(org.slug || org.id, key), label, active: tab === key }))}
      />

      {tab === "overview" ? <OverviewPart org={org} /> : null}
      {tab === "billing" ? <BillingPart org={org} /> : null}
      {tab === "modules" ? <ModulesPart org={org} /> : null}
      {tab === "users" ? <UsersPart org={org} /> : null}
      {tab === "settings" ? <SettingsPart org={org} sp={sp} /> : null}
    </div>
  );
}

async function OverviewPart({ org }: { org: Org }) {
  const [payments, smsUsed, jobsUsed, documentsUsed, granted, canView] = await Promise.all([
    getBillingEventsByOrg(org.id),
    getSmsUsage(org.id),
    countJobsThisMonth(org.id),
    countDocumentsThisMonth(org.id),
    prisma.orgModuleGrant.count({ where: { orgId: org.id } }),
    canViewWorkspace(org.id),
  ]);
  const documentLimit = PLAN_LIMITS[org.plan].maxDocumentsPerMonth;
  const jobLimit = PLAN_LIMITS[org.plan].maxJobsPerMonth;
  const smsLimit = SMS_PLAN_QUOTAS[org.plan] ?? 200;
  const paid = payments
    .filter((e) => e.status === "successful" && e.event === "charge.completed")
    .reduce((sum, e) => sum + e.amount, 0);
  const access = getOrgAccess(org);

  return (
    <>
      <Panel
        title="Where they stand"
        aside={<StatusBadge tone={access.isSuspended ? "danger" : "success"}>{access.isSuspended ? "Read-only" : "Full use"}</StatusBadge>}
      >
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Fact label="Plan">{planLabel(org.plan)}</Fact>
          <Fact label="Trial ends">{org.plan === "STARTER" ? "No end date" : fmt(org.trialEndsAt)}</Fact>
          <Fact label="Renews">{fmt(org.planRenewsAt)}</Fact>
          <Fact label="Jobs in total">{org._count.jobs}</Fact>
          <Fact label="Heard about Duukar from">{heardFromLabel(org.heardFrom)}</Fact>
          <Fact label="Modules">{granted === 0 ? "All" : `${granted} of ${ALL_MODULES.length}`}</Fact>
        </dl>
      </Panel>

      <StatCards
        phone="compact"
        cards={[
          { label: "Users", value: org._count.users, href: PLATFORM_ROUTES.org(org.slug, "users") },
          {
            label: "Jobs this month",
            value: jobLimit === Infinity ? jobsUsed : `${jobsUsed} of ${jobLimit}`,
            tone: isNearLimit(jobsUsed, jobLimit) ? "warn" : "neutral",
          },
          {
            label: "Documents this month",
            value: documentLimit === Infinity ? documentsUsed : `${documentsUsed} of ${documentLimit}`,
            tone: isNearLimit(documentsUsed, documentLimit) ? "warn" : "neutral",
          },
          { label: "Paid in total", value: formatMoney(paid), href: PLATFORM_ROUTES.org(org.slug, "billing") },
          { label: "SMS this month", value: `${smsUsed} of ${smsLimit}`, tone: smsUsed >= smsLimit ? "warn" : "neutral" },
        ]}
      />

      <Panel title="See what they see">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">30 minutes, look only. Recorded in the audit log.</p>
        {canView ? (
          <form action={startImpersonationAction}>
            <input type="hidden" name="orgId" value={org.id} />
            <SubmitButton variant="secondary">View as {org.name}</SubmitButton>
          </form>
        ) : (
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">Only available on duukar.com.</p>
        )}
      </Panel>
    </>
  );
}

async function BillingPart({ org }: { org: Org }) {
  const [events, grants] = await Promise.all([
    getBillingEventsByOrg(org.id),
    prisma.orgModuleGrant.findMany({ where: { orgId: org.id }, select: { module: true } }),
  ]);
  const losesOnFree = modulesOnFree(grants.map((g) => g.module)).lose.map((m) => MODULE_LABELS[m]);
  const payments = events.filter((e) => e.event !== "charge.rejected");
  const notices = events.length - payments.length;
  const { name } = org;
  const plans: Choice[] = PLANS.map((plan) => ({ value: plan, label: planLabel(plan), ...planChangeWords(name, org, plan, losesOnFree) }));
  const statuses: Choice[] = STATUSES.map((status) => ({
    value: status,
    label: platformStatusLabel({ plan: org.plan, billingStatus: status }),
    danger: status === "PAST_DUE" || status === "CANCELLED",
    ...statusChangeWords(name, org, status),
  }));
  const extensions: Choice[] = [7, 14, 30, 60, 90].map((days) => ({ value: String(days), label: `${days} days`, ...trialExtensionWords(name, org, days) }));

  return (
    <>
      <Panel title="Subscription">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Fact label="Plan">{planLabel(org.plan)}</Fact>
          <Fact label="Status">{platformStatusLabel(org)}</Fact>
          <Fact label="Trial ends">{org.plan === "STARTER" ? "No end date" : fmt(org.trialEndsAt)}</Fact>
          <Fact label="Renews">{fmt(org.planRenewsAt)}</Fact>
          {org.flwSubscriptionId ? <Fact label="Pesapal subscription number"><span className="mono">{org.flwSubscriptionId}</span></Fact> : null}
        </dl>
      </Panel>

      <Panel title="Payments" aside={<span className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{payments.length}</span>} flush>
        <DataTable
          frameless
          rows={payments}
          getRowKey={(e) => e.id}
          empty="No payments yet."
          columns={[
            { key: "date", header: "Date", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (e) => fmt(e.createdAt) },
            { key: "plan", header: "Plan", cell: (e) => (e.plan ? planLabel(e.plan) : "—") },
            {
              key: "status",
              header: "Result",
              cell: (e) => {
                const result = paymentResult(e.status);
                return <StatusBadge tone={result.tone}>{result.label}</StatusBadge>;
              },
            },
            {
              key: "amount",
              header: "Amount",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums",
              cell: (e) => (e.amount > 0 ? formatMoney(e.amount, normalizeCurrency(e.currency, "UGX")) : "—"),
            },
            { key: "reference", header: "Reference", className: "mono max-w-[180px] truncate text-[var(--ink-muted)]", cell: (e) => (e.txRef ? <span title={e.txRef}>{e.txRef}</span> : "—") },
          ]}
        />
        {notices > 0 ? (
          <p className="border-t border-[var(--line)] px-4 py-2.5 text-[0.75rem] text-[var(--ink-muted)]">
            {plural(notices, "notice")} from Pesapal about this business changed nothing. <Link href={`${PLATFORM_ROUTES.payments}?show=notices`} className="font-semibold text-[var(--accent)] hover:underline">See notices</Link>
          </p>
        ) : null}
      </Panel>

      <Panel title="Change by hand" description="Pesapal payments change these by themselves.">
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <ChoiceForm key={`plan-${org.plan}`} action={setPlanAction} orgId={org.id} name="plan" label="Plan" choices={plans} current={org.plan} submitLabel="Change plan" />
          <ChoiceForm key={`status-${org.billingStatus}`} action={setBillingStatusAction} orgId={org.id} name="status" label="Status" choices={statuses} current={org.billingStatus} submitLabel="Change status" />
          <ChoiceForm
            action={extendTrialAction}
            orgId={org.id}
            name="days"
            label="More trial time"
            choices={extensions}
            submitLabel="Extend trial"
          />
        </div>
      </Panel>
    </>
  );
}

async function ModulesPart({ org }: { org: Org }) {
  const grants = await prisma.orgModuleGrant.findMany({ where: { orgId: org.id }, select: { module: true } });
  const granted = grants.map((grant) => grant.module);
  return (
    <Panel title="Modules" description={"Does not change the plan or price."} flush>
      <ModuleAccessForm key={[...granted].sort().join()} action={setOrgModulesAction} orgId={org.id} orgName={org.name} granted={granted} />
    </Panel>
  );
}

async function UsersPart({ org }: { org: Org }) {
  const users = await prisma.user.findMany({
    where: { orgId: org.id, deletedAt: null },
    select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const admins = users.filter((user) => user.role === "ADMIN");

  return (
    <>
      <Panel title="Users" aside={<span className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{users.length}</span>} flush>
        <DataTable
          frameless
          rows={users}
          getRowKey={(user) => user.id}
          empty="No users."
          columns={[
            { key: "name", header: "Name", className: "font-semibold text-[var(--ink)]", cell: (user) => user.name },
            { key: "email", header: "Email", className: "text-[var(--ink-muted)] [overflow-wrap:anywhere]", cell: (user) => user.email },
            { key: "role", header: "Role", cell: (user) => enumLabel(user.role) },
            { key: "status", header: "Status", cell: (user) => <StatusBadge tone={user.isActive ? "success" : "neutral"}>{user.isActive ? "Active" : "Deactivated"}</StatusBadge> },
            { key: "joined", header: "Joined", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (user) => fmt(user.createdAt) },
          ]}
        />
      </Panel>

      {admins.length > 0 ? (
        <Panel title="An administrator is locked out" description="Sets a temporary password, turns off two-step sign-in and signs them out.">
          {admins.map((user) => (
            <FoldSection key={user.id} always title={user.name} hint={user.email}>
              <div className="rounded-b-xl border border-[var(--line)] px-4 py-3">
                <UserPasswordResetForm userId={user.id} action={resetOrgAdminPasswordAction} />
              </div>
            </FoldSection>
          ))}
        </Panel>
      ) : null}
    </>
  );
}

async function SettingsPart({ org, sp }: { org: Org; sp: { purgeError?: string; currencyError?: string; currencyChanged?: string } }) {
  const homeCurrency = normalizeCurrency(org.baseCurrency, "UGX");
  const [messaging, currencyImpact] = await Promise.all([
    getOrgWhatsAppConfig(org.id).catch(readFailed("(platform)/platform/orgs/[id]/page.tsx", null)),
    homeCurrencyChangeImpact(prisma, org.id, homeCurrency).catch(readFailed("(platform)/platform/orgs/[id]/page.tsx", null)),
  ]);
  const [changedFrom, changedTo] = String(sp.currencyChanged ?? "").split(",");
  const currencyChanged = isSupportedCurrency(changedTo ?? "") && changedTo === homeCurrency ? { from: changedFrom, to: changedTo } : null;
  // The current zone is always offered, even one outside the short list.
  const zones = COMMON_ZONES.some((option) => option.zone === org.timezone)
    ? COMMON_ZONES
    : [{ zone: org.timezone, label: org.timezone }, ...COMMON_ZONES];
  // Trades the console may give: Pilot and Live, and the business's own.
  const trades: Choice[] = (await tradeReleases().catch(() => []))
    .filter((t) => consoleMayAssign(t.release) || t.template.key === org.tradeKey)
    .map((t) => ({
      value: t.template.key,
      label: t.release === "pilot" ? `${t.template.name} (pilot)` : t.template.name,
      confirm: `${org.name}'s jobs will move through the stages of ${t.template.name}, in its words. Any stages they edited are removed. This is refused while they have an open job.`,
    }));
  const { deletionRequestedAt } = org;

  return (
    <>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="SMS sender name" description="Africa's Talking must approve it first. Blank uses the default.">
          <form action={setOrgSmsSenderAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="orgId" value={org.id} />
            <div className="min-w-0 flex-1 sm:max-w-xs">
              <label htmlFor="senderId" className={platformLabelClass}>Sender name, 11 letters or numbers at most</label>
              <input id="senderId" type="text" name="senderId" defaultValue={messaging?.atSenderId ?? ""} maxLength={11} pattern="[A-Za-z0-9]*" className={`${platformSelectClass} w-full`} />
            </div>
            <SubmitButton variant="secondary">Save</SubmitButton>
          </form>
        </Panel>
        <Panel title="Trade" description="What the business does. It decides the stages of every job, so it changes only when no job is open.">
          <ChoiceForm key={`trade-${org.tradeKey}`} action={setOrgTradeAction} orgId={org.id} name="trade" label="Trade" choices={trades} current={org.tradeKey} submitLabel="Change trade" />
        </Panel>
        <Panel title="Time zone" description="When their day starts on the dashboard.">
          <ChoiceForm key={org.timezone} action={setOrgTimezoneAction} orgId={org.id} name="timezone" label="Time zone" choices={zones.map((option) => ({ value: option.zone, label: option.label }))} current={org.timezone} submitLabel="Save" />
        </Panel>
      </div>

      {/* Only the platform owner can change it once records exist. */}
      <Panel id="home-currency" title="Home currency" aside={<span className="text-[0.8125rem] font-semibold text-[var(--ink)]">{currencyLabel(homeCurrency)}</span>}>
        {currencyChanged ? (
          <p role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[0.8125rem] font-semibold text-emerald-700 dark:text-emerald-400">
            Home currency changed from {currencyChanged.from} to {currencyChanged.to}. Nothing was converted.
          </p>
        ) : null}
        {sp.currencyError ? <p role="alert" className="text-[0.8125rem] font-semibold text-red-600 dark:text-red-400">{sp.currencyError}</p> : null}
        <div className="space-y-1.5 text-[0.8125rem] leading-5 text-[var(--ink-muted)]">
          <p>Nothing is converted. Old documents count as zero in totals until each has an exchange rate. Prices and targets keep their numbers.</p>
        </div>
        {!currencyImpact ? (
          <p className="text-[0.8125rem] font-semibold text-red-600">This business&rsquo;s records could not be checked, so the home currency cannot be changed now.</p>
        ) : currencyImpact.blockers.length > 0 ? (
          <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[0.8125rem] text-amber-700 dark:text-amber-400">
            <p className="font-semibold">The home currency cannot be changed for this business. It has:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {currencyImpact.blockers.map((blocker) => (
                <li key={blocker.key}>{blocker.label}: {blocker.count.toLocaleString("en-US")}</li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <p className="text-[0.8125rem] text-[var(--ink)]">
              If you change it now: {plural(currencyImpact.keptInOldCurrency, "record")} in {homeCurrency} will need an exchange rate;{" "}
              {plural(currencyImpact.relabelled.products, "product")}, {plural(currencyImpact.relabelled.salesTargets, "sales target")} and{" "}
              {plural(currencyImpact.relabelled.leads, "lead value")} will be read in the new currency.
            </p>
            <form action={changeOrgHomeCurrencyAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="orgId" value={org.id} />
              <label htmlFor="newCurrency" className="text-[0.8125rem] font-medium text-[var(--ink)]">New home currency</label>
              <select
                id="newCurrency"
                name="newCurrency"
                required
                defaultValue=""
                className={platformSelectClass}
              >
                <option value="" disabled>Choose a currency</option>
                {SUPPORTED_CURRENCIES.filter((code) => code !== homeCurrency).map((code) => (
                  <option key={code} value={code}>{currencyLabel(code)}</option>
                ))}
              </select>
              <input
                name="confirmName"
                required
                autoComplete="off"
                aria-label="Type the business's name to confirm"
                placeholder={`Type "${org.name}" to confirm`}
                className={`${platformSelectClass} w-full sm:w-72`}
              />
              <SubmitButton variant="danger">
                Change home currency
              </SubmitButton>
            </form>
          </>
        )}
      </Panel>

      <Panel title={org.isActive ? "Deactivate this business" : "Reactivate this business"}>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          {org.isActive
            ? "Staff can only look, but an administrator can still record payments. Nothing is deleted."
            : "Gives back full use if their plan is in order, and cancels any request to delete it."}
        </p>
        <ConfirmForm
          action={toggleOrgActive}
          fields={{ orgId: org.id, isActive: String(org.isActive) }}
          label={org.isActive ? "Deactivate" : "Reactivate"}
          variant={org.isActive ? "danger" : "secondary"}
          confirm={
            org.isActive
              ? { title: `Deactivate ${org.name}?`, description: "Their staff can no longer add or change anything, starting now, until you reactivate it. An administrator can still record payments.", confirmLabel: "Deactivate" }
              : { title: `Reactivate ${org.name}?`, description: `${accessWords(org)}${deletionRequestedAt ? " Their request to delete the business is cancelled." : ""}`, confirmLabel: "Reactivate" }
          }
        />
      </Panel>

      {/* Only once the workspace's own administrator has asked for deletion. */}
      {deletionRequestedAt ? (
        <Panel title="Deletion requested" aside={<StatusBadge tone="danger">Due by {fmt(new Date(deletionRequestedAt.getTime() + 30 * 86_400_000))}</StatusBadge>}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Their administrator asked on {fmt(deletionRequestedAt)}. This permanently removes the business, its records and its photos. Reactivate to cancel.
          </p>
          {sp.purgeError ? <p role="alert" className="text-[0.8125rem] font-semibold text-red-600 dark:text-red-400">{sp.purgeError}</p> : null}
          <form action={purgeOrganisationAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="orgId" value={org.id} />
            <input
              name="confirmName"
              required
              autoComplete="off"
              aria-label="Type the business's name to confirm"
              placeholder={`Type "${org.name}" to confirm`}
              className={`${platformSelectClass} w-full sm:w-72`}
            />
            <SubmitButton variant="danger">Delete permanently</SubmitButton>
          </form>
        </Panel>
      ) : null}
    </>
  );
}
