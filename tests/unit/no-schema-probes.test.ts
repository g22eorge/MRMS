/**
 * Issue #15: jobs and messaging code must not probe the schema before using
 * it. Schema reaches a database only through `prisma migrate deploy`
 * (AGENTS.md), so a missing table or column is a deployment fault to surface,
 * not something feature code works around. These are the SQLite-era patterns
 * that were removed; this keeps them from coming back.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const SCOPE = [
  ...files("app/(app)/jobs"),
  ...files("lib/notifications"),
  ...files("lib/jobs"),
  "app/api/jobs/route.ts",
  "app/api/webhooks/whatsapp/route.ts",
  "app/api/cron/whatsapp-retry/route.ts",
  "lib/payouts.ts",
];

const PROBES: Array<[string, RegExp]> = [
  ["a datamodel probe", /Prisma\.dmmf\.datamodel\.models/],
  ["a column-name match on an error", /message\.includes\("(serviceType|Unknown argument)/],
  ["a 'table may not exist' fallback", /may not exist|not yet deployed|isn't migrated|older deployments/i],
  ["a SQLite schema query", /sqlite_master|PRAGMA table_info/],
];

describe("jobs and messaging code does not probe the schema", () => {
  for (const file of SCOPE) {
    it(file, () => {
      const source = readFileSync(file, "utf8");
      for (const [what, pattern] of PROBES) {
        expect(pattern.test(source), `${file} contains ${what}`).toBe(false);
      }
    });
  }
});
