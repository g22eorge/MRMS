import path from "node:path";

/**
 * Backup naming + safety helpers. Dependency-free on purpose so unit tests
 * import this without server modules.
 *
 * Backups are `pg_dump -Fc` files. Nothing in the app makes them: the `backup`
 * service (scripts/pg-backup.sh) writes one every BACKUP_INTERVAL into the
 * `backups` volume, and `scripts/backup-db.sh` asks it for one on demand. The
 * app image has no pg_dump, so a "create backup" button would have nothing to
 * run — the page lists, downloads and deletes what the service produced.
 *
 * Restore is deliberately NOT an in-app operation: it drops and recreates the
 * live database, which cannot happen under a connected Prisma client. Restores
 * run via scripts/restore-db.sh (verified file, automatic pre-restore dump,
 * services stopped around it).
 */

/**
 * The three kinds of file this page will touch, and nothing else:
 *
 *   mrms-20261004T020000Z.dump             the backup service (UTC)
 *   mrms-dev-20261004-020000.dump          `bun run pg:export` in development
 *   mrms-prerestore-20261004T020000Z.dump  written by restore-db.sh before it
 *                                          replaces anything
 *
 * scripts/restore-db.sh carries the same pattern; change both together. The
 * pattern is the path-traversal defence — a name that does not match is
 * rejected before it is ever joined to a directory.
 */
const BACKUP_NAME = /^mrms-(\d{8}T\d{6}Z|dev-\d{8}-\d{6}|prerestore-\d{8}T\d{6}Z)\.dump$/;

export const BACKUP_SUFFIX = ".dump";

/** Retention is the backup service's, not the page's; shown for reference. */
export const BACKUP_KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS) || 14;

export function isValidBackupName(name: string): boolean {
  return BACKUP_NAME.test(name);
}

/** The backup service's own naming, UTC. Kept here so there is one definition. */
export function backupFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `mrms-${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `T${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}Z${BACKUP_SUFFIX}`
  );
}

/**
 * Where the dumps are. Production mounts the `backups` volume at /backups and
 * sets BACKUP_DIR; development falls back to ./backups, which the app container
 * sees through its bind mount and where `pg:export` writes.
 */
export function resolveBackupDir(): string {
  if (process.env.BACKUP_DIR) return path.resolve(process.env.BACKUP_DIR);
  return path.join(process.cwd(), "backups");
}

export type BackupEntry = { name: string; bytes: number; createdAt: Date };

/** Sort newest-first for display. Pure — takes stat rows, returns them ordered. */
export function sortBackupsNewestFirst(entries: BackupEntry[]): BackupEntry[] {
  return [...entries].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Names older than keepDays (relative to now). Pure — the caller deletes. */
export function pruneCandidates(entries: BackupEntry[], keepDays: number, now: Date = new Date()): string[] {
  const cutoff = now.getTime() - keepDays * 86_400_000;
  return entries.filter((e) => e.createdAt.getTime() < cutoff).map((e) => e.name);
}

/** The file the backup service writes after each run (scripts/pg-backup.sh). */
export const BACKUP_STATUS_FILE = "backup-status.txt";

export type BackupRunStatus = {
  at: string | null;
  dump: string | null;
  offsite: string | null;
  /** "yes" when the off-site copy was encrypted with age before it left the server. */
  offsiteEncrypted: string | null;
  /** Why the last off-site copy failed, from the encryption or upload tool. */
  offsiteError: string | null;
  /** The last restore test: ok, failed, or never. Null from a service older than the test. */
  restore: string | null;
  restoreAt: string | null;
  /** How often the service tests a restore, in days (BACKUP_RESTORE_TEST_DAYS). */
  restoreEveryDays: number | null;
};

/** Reads `at=… dump=… offsite=…` lines. Pure: the caller reads the file. */
export function parseBackupStatus(text: string | null | undefined): BackupRunStatus | null {
  if (!text) return null;
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    const [key, ...rest] = line.split("=");
    if (key && rest.length) values.set(key.trim(), rest.join("=").trim());
  }
  return {
    at: values.get("at") ?? null,
    dump: values.get("dump") ?? null,
    offsite: values.get("offsite") ?? null,
    offsiteEncrypted: values.get("offsite_encrypted") ?? null,
    offsiteError: values.get("offsite_error") || null,
    restore: values.get("restore") ?? null,
    restoreAt: values.get("restore_at") || null,
    restoreEveryDays: Number(values.get("restore_every_days")) > 0 ? Number(values.get("restore_every_days")) : null,
  };
}

/**
 * What is wrong with the backups, in words an owner can act on, or nothing
 * (owner, 2026-12-20). A failed dump or off-site copy used to be written only
 * to the backup container's log, and nothing said when copies lived on the
 * database's own server alone. Pure.
 */
export function backupWarnings(input: { newest: Date | null; status: BackupRunStatus | null; remote: string | null | undefined; now?: Date }): string[] {
  const now = input.now ?? new Date();
  const out: string[] = [];
  const day = 86_400_000;
  if (!input.newest) out.push("There is no backup at all. Check that the backup service is running.");
  else if (now.getTime() - input.newest.getTime() > 26 * 60 * 60 * 1000) {
    const days = Math.floor((now.getTime() - input.newest.getTime()) / day);
    out.push(`The newest backup is ${days >= 1 ? `${days} day${days === 1 ? "" : "s"}` : "over a day"} old. Backups run daily, so the last ones failed.`);
  }
  if (input.status?.dump === "failed") out.push("The last backup run failed. The backups listed below are older ones.");
  if (!input.remote?.trim() && input.status?.offsite !== "ok") {
    out.push("Backups are kept on this server only. If the server is lost, they are lost with it. Set an off-site copy (BACKUP_REMOTE).");
  } else if (input.status?.offsite === "failed") {
    const why = input.status.offsiteError ? ` The tool said: ${input.status.offsiteError}` : "";
    out.push(`The last off-site copy failed, so the newest backup is on this server only.${why}`);
  } else if (input.status?.offsite === "ok" && input.status.offsiteEncrypted === "no") {
    out.push("The off-site copy is not encrypted, so whoever reaches that storage can read every business's records. Set BACKUP_AGE_RECIPIENT.");
  }
  if (input.status?.restore === "failed") {
    out.push("The last restore test failed, so the newest backup may not bring the data back. Check the backup service's log.");
  } else if (input.status?.restore === "ok" && input.status.restoreAt) {
    const tested = stampToDate(input.status.restoreAt);
    // Two days of slack past the service's own interval (7 unless set).
    const allowed = ((input.status.restoreEveryDays ?? 7) + 2) * day;
    if (tested && now.getTime() - tested.getTime() > allowed) {
      out.push(`No restore test has passed in ${Math.floor((now.getTime() - tested.getTime()) / day)} days.`);
    }
  }
  return out;
}

/** 20261221T020000Z, as the backup service writes it, to a Date. Null when it does not read. */
export function stampToDate(stamp: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}
