/**
 * Backups that stopped, failed or live on one server are named, not left in a
 * container log (owner, 2026-12-20).
 */
import { expect, test } from "bun:test";

import { backupWarnings, parseBackupStatus } from "@/lib/backups";

const now = new Date("2026-12-20T09:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

test("a fresh backup copied off-site is fine", () => {
  const status = parseBackupStatus("at=20261220T020000Z\ndump=ok\noffsite=ok\n");
  expect(backupWarnings({ newest: hoursAgo(7), status, remote: "offsite:b/mrms", now })).toEqual([]);
});

test("an old newest backup, a failed run and no off-site copy are each named", () => {
  const status = parseBackupStatus("at=20261219T020000Z\ndump=failed\noffsite=off\n");
  const warnings = backupWarnings({ newest: hoursAgo(55), status, remote: "", now });
  expect(warnings).toHaveLength(3);
  expect(warnings[0]).toContain("2 days old");
  expect(warnings.join(" ")).toContain("this server only");
});

test("no backup at all is named", () => {
  expect(backupWarnings({ newest: null, status: null, remote: "x", now })[0]).toContain("no backup at all");
});

test("a failed off-site copy is named", () => {
  const status = parseBackupStatus("dump=ok\noffsite=failed");
  expect(backupWarnings({ newest: hoursAgo(2), status, remote: "offsite:b", now })).toEqual([
    "The last off-site copy failed, so the newest backup is on this server only.",
  ]);
});

test("an off-site copy that left the server unencrypted is named", () => {
  const status = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=no\nrestore=ok\nrestore_at=20261219T020000Z");
  const warnings = backupWarnings({ newest: hoursAgo(2), status, remote: "offsite:b", now });
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain("BACKUP_AGE_RECIPIENT");
});

test("an encrypted off-site copy with a recent restore test is fine", () => {
  const status = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=yes\nrestore=ok\nrestore_at=20261219T020000Z");
  expect(status?.restoreAt).toBe("20261219T020000Z");
  expect(backupWarnings({ newest: hoursAgo(2), status, remote: "offsite:b", now })).toEqual([]);
});

test("a failed restore test is named", () => {
  const status = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=yes\nrestore=failed\nrestore_at=20261220T020000Z");
  expect(backupWarnings({ newest: hoursAgo(2), status, remote: "offsite:b", now }).join(" ")).toContain("restore test failed");
});

test("a restore test that has not run for over a week is named", () => {
  const status = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=yes\nrestore=ok\nrestore_at=20261201T020000Z");
  expect(backupWarnings({ newest: hoursAgo(2), status, remote: "offsite:b", now }).join(" ")).toContain("No restore test has passed in 19 days");
});

test("the restore test warning follows the service's own interval, and is quiet when the test is off", () => {
  const monthly = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=yes\nrestore=ok\nrestore_at=20261201T020000Z\nrestore_every_days=30");
  expect(backupWarnings({ newest: hoursAgo(2), status: monthly, remote: "offsite:b", now })).toEqual([]);
  const off = parseBackupStatus("dump=ok\noffsite=ok\noffsite_encrypted=yes\nrestore=off\nrestore_at=20261101T020000Z\nrestore_every_days=0");
  expect(backupWarnings({ newest: hoursAgo(2), status: off, remote: "offsite:b", now })).toEqual([]);
});

test("a failed off-site copy says what the tool reported", () => {
  const status = parseBackupStatus("dump=ok\noffsite=failed\noffsite_error=upload: AccessDenied: Access Denied\n");
  const warnings = backupWarnings({ newest: new Date(), status, remote: "offsite:bucket/mrms" });
  expect(warnings.some((w) => w.includes("The tool said: upload: AccessDenied"))).toBe(true);
});
