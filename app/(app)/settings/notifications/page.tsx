import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";
import { loadScreenWords } from "@/lib/trades/screen-words";

import { getUserPreferences } from "@/lib/notifications";
import { getCurrentUserRole } from "@/lib/session";

import { NotificationPrefsForm } from "@/components/settings/NotificationPrefsForm";
import { FollowUpSettingsCard } from "@/components/settings/FollowUpSettingsCard";
import { PaymentReminderSettingsCard } from "@/components/settings/PaymentReminderSettingsCard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function NotificationSettingsPage() {
  const { user } = await getCurrentUserRole();
  if (!pageAdmits("/settings/notifications", user)) {
    redirect("/dashboard");
  }
  const prefs = await getUserPreferences(user.id);

  // Reminders speak to customers without a person deciding to, so the control
  // sits with ADMIN alone rather than with everyone who can read notifications.
  const canManageReminders = user.role === "ADMIN";
  const reminderSettings = canManageReminders && user.orgId
    ? await prisma.paymentReminderSettings.findUnique({ where: { orgId: user.orgId } })
    : null;

  const followUps = canManageReminders && user.orgId
    ? await prisma.followUpSettings.findUnique({
        where: { orgId: user.orgId },
        select: { enabled: true, dryRun: true, whatsAppApproved: true, minSaleAmount: true },
      })
    : null;

  const sw = user.orgId ? await loadScreenWords(user.orgId) : null;
  const tradeWorker = sw?.staged ? sw.worker : null;

  return (
    <section className="max-w-3xl space-y-4">

      {canManageReminders && user.orgId ? (
        <PaymentReminderSettingsCard
          orgId={user.orgId}
          settings={reminderSettings ? {
            enabled: reminderSettings.enabled,
            dryRun: reminderSettings.dryRun,
            paymentTermsDays: reminderSettings.paymentTermsDays,
            manualReviewAbove: reminderSettings.manualReviewAbove,
            statementForMultiInvoice: reminderSettings.statementForMultiInvoice,
            quietHourStart: reminderSettings.quietHourStart,
            quietHourEnd: reminderSettings.quietHourEnd,
          } : null}
        />
      ) : null}

      {canManageReminders && user.orgId ? <FollowUpSettingsCard orgId={user.orgId} settings={followUps} /> : null}

      <NotificationPrefsForm prefs={prefs} morningSummary={user.role === "ADMIN"} worker={tradeWorker} />
    </section>
  );
}
