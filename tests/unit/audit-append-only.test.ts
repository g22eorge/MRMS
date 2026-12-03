/**
 * Audit records are kept forever (owner decision, 2026-12-03). Nothing in the
 * application deletes or rewrites an audit row, on a schedule or otherwise.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx|mjs)$/.test(name) ? [path] : [];
  });
}

test("no application code deletes or updates audit rows", () => {
  const change = /\b(systemAuditEvent|auditLog)\.(delete|deleteMany|update|updateMany|upsert)\(/;
  const offenders = [...files("app"), ...files("lib"), ...files("scripts")].filter((file) => change.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
});
