/**
 * Issue #11, slice 3: issueJobInvoice (lib/commercial/job-invoice.ts) is the
 * one writer of Job.invoiceNumber and Job.invoiceIssuedAt, so a job's number
 * is always its issued invoice's number. This scans every job write in app/
 * and lib/ for those fields.
 *
 * Allowed besides it: the data-heal renumbering of legacy numbers on jobs
 * that never had an invoice, and the admin demo-data seeder.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "bun:test";

const ALLOWED = new Set([
  "lib/commercial/job-invoice.ts",
  "lib/document-number-heal.ts",
  "app/api/admin/seed-demo-finance/route.ts",
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** The argument of each job.update/updateMany/upsert/create call. */
function jobWrites(source: string): string[] {
  const out: string[] = [];
  const re = /\bjob\.(update|updateMany|upsert|create)\(/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    const start = i;
    for (; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")" && --depth === 0) break;
    }
    out.push(source.slice(start, i + 1));
  }
  return out;
}

it("only issueJobInvoice writes a job's invoice number", () => {
  const offenders = [...files("app"), ...files("lib")]
    .filter((file) => !ALLOWED.has(file))
    .filter((file) => jobWrites(readFileSync(file, "utf8")).some((call) => /\binvoice(Number|IssuedAt)\b/.test(call)));
  expect(offenders).toEqual([]);
});
