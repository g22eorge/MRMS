import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Postgres will not compare an enum column with a bound parameter: Prisma sends
 * the value as text and the query fails with `operator does not exist:
 * "JobStatus" = text`. On 2026-12-08 that took the whole Reports page down.
 * Raw SQL must cast the column: `"status"::text IN (${Prisma.join(...)})`.
 */
// Every column whose type is an enum, read from the schema so new ones are covered.
const SCHEMA = readFileSync("prisma/schema.prisma", "utf8");
const ENUMS = new Set([...SCHEMA.matchAll(/^enum (\w+)/gm)].map((m) => m[1]));
const ENUM_COLUMNS = [
  ...new Set([...SCHEMA.matchAll(/^\s+(\w+)\s+(\w+)(\[\])?\??/gm)].filter((m) => ENUMS.has(m[2])).map((m) => m[1])),
];
const PATTERN = new RegExp(`"(${ENUM_COLUMNS.join("|")})"\\s*(=|IN|<>|!=)\\s*\\(?\\$\\{`, "g");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("raw SQL compares enum columns as text", () => {
  test("no enum column is compared with a bound value uncast", () => {
    const offenders = [...files("app"), ...files("lib")].flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(PATTERN)].map((m) => `${path}: ${m[0]}`),
    );
    expect(offenders).toEqual([]);
  });
});
