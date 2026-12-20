// Reads the live session and the backups directory, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { pageAdmits } from "@/lib/nav/page-guards";
import { promises as fs } from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";

import { getCurrentUserRole } from "@/lib/session";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { checkCanManageBackups, checkIsPlatformAdmin } from "@/lib/platform-admin";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { DataTable } from "@/components/ui/DataTable";
import { formatEATDateTime } from "@/lib/date-eat";
import {
  BACKUP_KEEP_DAYS,
  isValidBackupName,
  resolveBackupDir,
  sortBackupsNewestFirst,
  backupWarnings,
  BACKUP_STATUS_FILE,
  parseBackupStatus,
  type BackupEntry,
} from "@/lib/backups";
import { readFailed } from "@/lib/read-failed";

async function listBackups(): Promise<BackupEntry[]> {
  const dir = resolveBackupDir();
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const entries: BackupEntry[] = [];
  for (const name of files) {
    if (!isValidBackupName(name)) continue;
    try {
      const stat = await fs.stat(path.join(dir, name));
      if (!stat.isFile()) continue;
      entries.push({ name, bytes: stat.size, createdAt: stat.mtime });
    } catch {
      continue;
    }
  }
  return sortBackupsNewestFirst(entries);
}

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const quietButton = "btn-premium-secondary inline-flex h-8 items-center rounded-lg px-3 text-[0.75rem] font-semibold";
const deleteButton =
  "inline-flex h-8 items-center rounded-lg border border-red-400/30 bg-red-500/5 px-3 text-[0.75rem] font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400";

function formatBytes(bytes: number) {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default async function BackupsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; deleted?: string; error?: string }>;
}) {
  const { user } = await getCurrentUserRole();
  // Platform admin only: a backup is the whole database, every organisation's.
  if (!pageAdmits("/settings/backups", { ...user, platformAdmin: checkIsPlatformAdmin(user.email ?? "") })) {
    redirect("/dashboard");
  }
  const feedback = await searchParams;
  const entries = await listBackups();
  const runStatus = parseBackupStatus(await fs.readFile(path.join(resolveBackupDir(), BACKUP_STATUS_FILE), "utf8").catch(readFailed("(app)/settings/backups/page.tsx", null)));
  const warnings = backupWarnings({ newest: entries[0]?.createdAt ?? null, status: runStatus, remote: process.env.BACKUP_REMOTE });
  // There is no "create backup" action. It used VACUUM INTO, which is SQLite
  // and does not exist in Postgres, and its replacement — pg_dump — is not in
  // the app image. The backup service makes them; scripts/backup-db.sh asks it
  // for one on demand.

  async function deleteBackupAction(formData: FormData) {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (!(await checkCanManageBackups(actor))) return;
    const name = String(formData.get("name") ?? "");
    if (!isValidBackupName(name)) {
      redirect("/settings/backups?error=Invalid+backup+name");
    }
    // Not `.catch(() => undefined)`: that reported "Deleted" whether or not the
    // file went, which is how a permissions problem on the shared volume would
    // have stayed invisible. Say what happened.
    try {
      await fs.unlink(path.join(resolveBackupDir(), name));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "unknown error";
      redirect(`/settings/backups?error=${encodeURIComponent(`Could not delete ${name} (${code})`)}`);
    }
    await writeSystemAuditEvent({
      orgId: actor.orgId ?? null,
      actorUserId: actor.id,
      entityType: "Backup",
      entityId: name,
      action: "BACKUP_DELETED",
      summary: `Deleted database backup ${name}`,
    });
    redirect(`/settings/backups?deleted=${encodeURIComponent(name)}`);
  }

  const rowActions = (entry: BackupEntry) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <a href={`/api/admin/backups/${entry.name}`} className={quietButton}>
        Download
      </a>
      <form action={deleteBackupAction}>
        <input type="hidden" name="name" value={entry.name} />
        <ConfirmSubmitButton
          message={`Delete backup ${entry.name}? This cannot be undone.`}
          className={deleteButton}
        >
          Delete
        </ConfirmSubmitButton>
      </form>
    </div>
  );

  return (
    <div className="space-y-4">
      {feedback.error ? (
        <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
          {feedback.error}
        </p>
      ) : null}
      {feedback.created ? (
        <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400 [overflow-wrap:anywhere]">
          Backup created: {feedback.created}
        </p>
      ) : null}
      {feedback.deleted ? (
        <p role="status" className="rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
          Deleted: {feedback.deleted}
        </p>
      ) : null}

      {warnings.map((warning) => (
        <p key={warning} role="alert" className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-amber-700 dark:text-amber-400 [overflow-wrap:anywhere]">
          {warning}
        </p>
      ))}

      <section className={cardClass}>
        <p className={cardHead}>Backups kept ({entries.length})</p>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">Kept for {BACKUP_KEEP_DAYS} days in <code>{resolveBackupDir()}</code>.</p>
        <DataTable
          frameless
          rows={entries}
          getRowKey={(entry) => entry.name}
          empty="No backups yet."
          actions={rowActions}
          columns={[
            {
              key: "file",
              header: "File",
              cell: (entry) => <span className="mono font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{entry.name}</span>,
            },
            {
              key: "made",
              header: "Made",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (entry) => formatEATDateTime(entry.createdAt),
            },
            {
              key: "size",
              header: "Size",
              align: "right",
              className: "whitespace-nowrap tabular-nums",
              cell: (entry) => formatBytes(entry.bytes),
            },
          ]}
          renderMobileCard={(entry) => (
            <div className="space-y-2 px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="mono min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{entry.name}</p>
                <p className="shrink-0 tabular-nums text-[var(--ink)]">{formatBytes(entry.bytes)}</p>
              </div>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">{formatEATDateTime(entry.createdAt)}</p>
              {rowActions(entry)}
            </div>
          )}
        />
      </section>

      <section className={cardClass}>
        <p className={cardHead}>Taking a backup</p>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">Runs by itself, daily by default. To take one now, on the server: <code>./scripts/backup-db.sh</code></p>
      </section>

      <section className={cardClass}>
        <p className={cardHead}>Putting a backup back</p>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">On the server: <code>scripts/restore-db.sh &lt;file&gt; --force</code>. This replaces all live data and stops the app while it runs. The current data is backed up first.</p>
      </section>
    </div>
  );
}
