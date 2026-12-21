/**
 * Business separation guard rails (owner, 2026-12-21).
 *
 * Duukar keeps businesses apart in code, not in the database, so these tests
 * stop the two ways that quietly breaks: a model with an orgId column that the
 * scoped client does not know about, and a new query on a business's records
 * that names no business (scripts/lib/tenant-scope-scan.mjs explains both).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ORG_SCOPED_MODELS } from "@/lib/org-scoped-models";
import { BASELINE_PATH, orgScopedModels, scanRepo, unscopedCalls } from "../../scripts/lib/tenant-scope-scan.mjs";

const root = join(import.meta.dir, "..", "..");
const schemaModels = orgScopedModels(readFileSync(join(root, "prisma/schema.prisma"), "utf8"));

describe("business separation", () => {
  test("every model with an orgId column is known to the scoped client", () => {
    const missing = [...schemaModels].filter((m) => !ORG_SCOPED_MODELS.has(m)).sort();
    expect(missing).toEqual([]);
  });

  test("no file gains a query on a business's records that names no business", () => {
    const baseline = JSON.parse(readFileSync(join(root, BASELINE_PATH), "utf8")) as Record<string, number>;
    const now = scanRepo(root) as Record<string, number>;
    const grown = Object.entries(now)
      .filter(([file, n]) => n > (baseline[file] ?? 0))
      .map(([file, n]) => `${file}: ${baseline[file] ?? 0} -> ${n}`);
    // Each line is a file with a new call that never mentions orgId. Add the
    // filter, read through orgDb(), or, if crossing businesses is the point,
    // raise its count in tests/unit/tenant-scope-baseline.json and say why.
    expect(grown).toEqual([]);
  });
});

describe("the scan itself", () => {
  const models = new Set(["Job", "Client"]);

  test("flags a read by id with no business", () => {
    expect(unscopedCalls(`await prisma.job.findFirst({ where: { id } })`, models)).toEqual(["Job.findFirst"]);
  });

  test("passes a call that filters by business, on the client or a transaction", () => {
    expect(unscopedCalls(`prisma.job.findMany({ where: { orgId, status: "OPEN" } })`, models)).toEqual([]);
    expect(unscopedCalls(`tx.client.updateMany({ where: { id, orgId: user.orgId }, data })`, models)).toEqual([]);
  });

  test("reads nested brackets and strings without losing its place", () => {
    const text = `prisma.client.findMany({ where: { name: { contains: "a)b" } }, orderBy: [{ id: "asc" }] }); prisma.job.count({ where: { orgId } })`;
    expect(unscopedCalls(text, models)).toEqual(["Client.findMany"]);
  });

  test("ignores models without an orgId and creates", () => {
    expect(unscopedCalls(`prisma.organization.findUnique({ where: { id } }); prisma.job.create({ data })`, models)).toEqual([]);
  });
});
