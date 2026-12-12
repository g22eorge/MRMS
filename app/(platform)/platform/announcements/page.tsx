import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { Panel, platformLabelClass, platformSelectClass } from "@/components/platform/Panel";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatEATMediumDate } from "@/lib/date-eat";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { prisma } from "@/lib/prisma";

import { createAnnouncementAction, deleteAnnouncementAction, toggleAnnouncementAction } from "./actions";

export const dynamic = "force-dynamic";

const LEVEL: Record<string, { label: string; tone: BadgeTone }> = {
  INFO: { label: "Information", tone: "info" },
  WARNING: { label: "Warning", tone: "warning" },
  CRITICAL: { label: "Urgent", tone: "danger" },
};

type Window = { isActive: boolean; startsAt: Date | null; endsAt: Date | null };

function showing(a: Window, now: Date): { label: string; tone: BadgeTone } {
  if (!a.isActive) return { label: "Hidden", tone: "neutral" };
  if (a.startsAt && a.startsAt > now) return { label: "Not started", tone: "info" };
  if (a.endsAt && a.endsAt < now) return { label: "Ended", tone: "neutral" };
  return { label: "Showing now", tone: "success" };
}

export default async function PlatformAnnouncementsPage() {
  await requirePlatformAdmin();

  const announcements = await prisma.systemAnnouncement.findMany({ orderBy: { createdAt: "desc" } });
  const now = new Date();
  const field = `${platformSelectClass} w-full`;

  return (
    <div className="space-y-4">
      <Panel title="New announcement" description="Every business sees it at the top of their pages as soon as it is published, or from its start date.">
        <form action={createAnnouncementAction} className="space-y-3">
          <div>
            <label htmlFor="title" className={platformLabelClass}>Title</label>
            <input id="title" name="title" required className={field} />
          </div>
          <div>
            <label htmlFor="body" className={platformLabelClass}>Message</label>
            <textarea id="body" name="body" required rows={3} className={`${field} h-auto py-2`} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="level" className={platformLabelClass}>Kind</label>
              <select id="level" name="level" defaultValue="INFO" className={field}>
                {Object.entries(LEVEL).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="startsAt" className={platformLabelClass}>Starts (optional)</label>
              <input id="startsAt" type="datetime-local" name="startsAt" className={field} />
            </div>
            <div>
              <label htmlFor="endsAt" className={platformLabelClass}>Ends (optional)</label>
              <input id="endsAt" type="datetime-local" name="endsAt" className={field} />
            </div>
          </div>
          <SubmitButton>Publish</SubmitButton>
        </form>
      </Panel>

      <Panel title="Published" aside={<span className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{announcements.length}</span>} flush>
        {announcements.length === 0 ? (
          <p className="px-4 py-10 text-center text-[0.8125rem] text-[var(--ink-muted)]">No announcements yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {announcements.map((a) => {
              const level = LEVEL[a.level] ?? LEVEL.INFO;
              const state = showing(a, now);
              return (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">{a.title}</p>
                      <StatusBadge tone={level.tone}>{level.label}</StatusBadge>
                      <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                    </div>
                    <p className="mt-1 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{a.body}</p>
                    <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                      Published {formatEATMediumDate(a.createdAt)}
                      {a.startsAt ? `, from ${formatEATMediumDate(a.startsAt)}` : ""}
                      {a.endsAt ? `, until ${formatEATMediumDate(a.endsAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <form action={toggleAnnouncementAction}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="isActive" value={String(a.isActive)} />
                      <SubmitButton variant="secondary" size="sm">{a.isActive ? "Hide" : "Show"}</SubmitButton>
                    </form>
                    <OverflowDangerAction
                      label="Delete announcement"
                      action={deleteAnnouncementAction}
                      fields={{ id: a.id }}
                      confirm={{ title: "Delete this announcement?", description: `"${a.title}" is removed for every business and cannot be brought back. To take it down for now, hide it instead.`, confirmLabel: "Delete" }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
