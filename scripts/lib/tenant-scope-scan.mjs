/**
 * Finds database calls on a business's records that name no business.
 *
 * Duukar keeps businesses apart in code: every query on a model with an orgId
 * column has to filter by the signed-in business. About 230 files query the
 * raw client, and one forgotten filter shows one shop's clients or money to
 * another. This scan lists every call on such a model, through `prisma.` or a
 * transaction's `tx.`, whose arguments never mention orgId.
 *
 * Many of those are safe (a record read by id and its orgId checked on the
 * next line, a scheduled job that runs across businesses on purpose), so the
 * scan does not decide. tests/unit/tenant-scope.test.ts compares it with
 * tests/unit/tenant-scope-baseline.json, a count per file reviewed on
 * 2026-12-20 (no cross business read or write was found then), and fails when
 * a file gains a call that names no business. The fix is to add the orgId
 * filter, read through orgDb(), or, when crossing businesses is the point,
 * raise that file's count in the baseline with a reason in the commit.
 *
 * Plain text matching, no compiler: it reads the balanced brackets after
 * `prisma.model.op(`. Dependency-free so the test and the CLI share it.
 *
 *   node scripts/lib/tenant-scope-scan.mjs            print counts
 *   node scripts/lib/tenant-scope-scan.mjs --write    rewrite the baseline
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const OPS = [
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
  "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany",
  "count", "aggregate", "groupBy",
];

/** Model names (PascalCase) that carry an orgId column, read from the schema. */
export function orgScopedModels(schemaText) {
  const out = new Set();
  const re = /^model (\w+) \{([\s\S]*?)^\}/gm;
  for (let m = re.exec(schemaText); m; m = re.exec(schemaText)) {
    if (/^\s+orgId\s/m.test(m[2])) out.add(m[1]);
  }
  return out;
}

function clientName(model) {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

/** The text between the bracket at `open` and its match, or null. */
function balanced(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null;
}

/** Calls in one file's text on scoped models that never mention orgId. */
export function unscopedCalls(text, models) {
  const names = new Map([...models].map((m) => [clientName(m), m]));
  const re = new RegExp(`\\b(?:prisma|tx)\\.(\\w+)\\.(${OPS.join("|")})\\s*\\(`, "g");
  const found = [];
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const model = names.get(m[1]);
    if (!model) continue;
    const args = balanced(text, m.index + m[0].length - 1);
    if (args === null || /\borgId\b/.test(args)) continue;
    found.push(`${model}.${m[2]}`);
  }
  return found;
}

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

/** { "app/x/page.tsx": 3, ... } for every file under app/ and lib/ with an unscoped call. */
export function scanRepo(root) {
  const models = orgScopedModels(readFileSync(join(root, "prisma/schema.prisma"), "utf8"));
  const counts = {};
  for (const top of ["app", "lib"]) {
    for (const file of walk(join(root, top), [])) {
      const n = unscopedCalls(readFileSync(file, "utf8"), models).length;
      if (n > 0) counts[relative(root, file).split("\\").join("/")] = n;
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

export const BASELINE_PATH = "tests/unit/tenant-scope-baseline.json";

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const counts = scanRepo(root);
  if (process.argv.includes("--write")) {
    writeFileSync(join(root, BASELINE_PATH), `${JSON.stringify(counts, null, 2)}\n`);
    console.log(`wrote ${BASELINE_PATH}: ${Object.keys(counts).length} files`);
  } else {
    for (const [file, n] of Object.entries(counts)) console.log(`${String(n).padStart(4)}  ${file}`);
    console.log(`${Object.values(counts).reduce((a, b) => a + b, 0)} calls in ${Object.keys(counts).length} files`);
  }
}
