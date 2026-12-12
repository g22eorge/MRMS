import { pageAdmits } from "@/lib/nav/page-guards";
import Link from "next/link";
import { redirect } from "next/navigation";

import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { getUserPreferences } from "@/lib/notifications";
import { getCurrentUserRole } from "@/lib/session";

import { NotificationPrefsForm } from "@/components/settings/NotificationPrefsForm";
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

  const canSeeOutbox = user.role === "ADMIN" || user.role === "OPS";
  const canSeeTemplates = user.role === "ADMIN" || user.role === "OPS";
  const canSeeWhatsApp = user.role === "ADMIN";

  return (
    <section className="max-w-3xl space-y-4">
      {(canSeeOutbox || canSeeTemplates || canSeeWhatsApp) && (
        <nav aria-label="Messages to customers" className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2">
          {canSeeOutbox && (
            <Link href={COMMUNICATIONS_ROUTES.outbox} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">
              Messages sent
            </Link>
          )}
          {canSeeTemplates && (
            <Link href={COMMUNICATIONS_ROUTES.templates} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">
              Message wording
            </Link>
          )}
          {canSeeWhatsApp && (
            <Link href={COMMUNICATIONS_ROUTES.whatsapp} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">
              WhatsApp setup
            </Link>
          )}
        </nav>
      )}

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

      <NotificationPrefsForm prefs={prefs} morningSummary={user.role === "ADMIN"} />
    </section>
  );
}
