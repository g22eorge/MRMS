import Link from "next/link";

import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatEATDateTime } from "@/lib/date-eat";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { CHANNEL_LABEL, loadMessageHealth, type MessageState } from "@/lib/platform/message-health";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";

export const dynamic = "force-dynamic";

const STATE: Record<MessageState, { label: string; tone: BadgeTone }> = {
  SENDING: { label: "Sending", tone: "success" },
  SOME_FAILED: { label: "Some failed", tone: "warning" },
  NOT_SENDING: { label: "Not sending", tone: "danger" },
  NOT_SET_UP: { label: "Not set up", tone: "neutral" },
};

/** Whether each business's email, WhatsApp and SMS are going out. */
export default async function PlatformMessagesPage() {
  await requirePlatformAdmin();
  const rows = await loadMessageHealth();

  return (
    <div className="space-y-4">
      <DataTable
        stickyHeader
        rows={rows}
        getRowKey={(r) => `${r.orgId}-${r.channel}`}
        empty="No messages in the last 7 days."
        columns={[
          {
            key: "org",
            header: "Business",
            cell: (r) => <Link href={PLATFORM_ROUTES.org(r.orgId)} className="font-medium text-[var(--ink)] hover:underline">{r.orgName}</Link>,
          },
          { key: "channel", header: "Sent by", cell: (r) => CHANNEL_LABEL[r.channel] },
          { key: "state", header: "State", cell: (r) => <StatusBadge tone={STATE[r.state].tone}>{STATE[r.state].label}</StatusBadge> },
          { key: "sent", header: "Sent", align: "right", className: "tabular-nums", cell: (r) => r.sent },
          { key: "failed", header: "Failed", align: "right", className: "tabular-nums", cell: (r) => r.failed },
          {
            key: "lastSent",
            header: "Last sent",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (r) => (r.lastSentAt ? formatEATDateTime(r.lastSentAt) : "Not in 7 days"),
          },
          {
            key: "reason",
            header: "Last failure",
            className: "text-[var(--ink-muted)] [overflow-wrap:anywhere]",
            cell: (r) => r.reason ?? "—",
          },
        ]}
      />
      <p className="px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        Password resets and Duukar&rsquo;s other account emails are not in this list. One that fails is under <Link href={PLATFORM_ROUTES.errors} className="underline">Errors</Link>.
      </p>
    </div>
  );
}
