/**
 * ADR-006: the job's copies of its billing facts each have exactly one
 * writer, so reading them is the same as reading the records they come from.
 *
 * - Job.clientPaid* follows the job's Invoice: only the payment sync
 *   (lib/commercial/payment-sync.ts) writes it.
 * - Job.externalPaid* follows the TechnicianPayout records: only
 *   lib/commercial/technician-payouts.ts writes it. (Flags set before that rule
 *   stay as history, so reads keep using this column.)
 * - Job.invoiceNumber / invoiceIssuedAt follow the issued Invoice: only
 *   issueJobInvoice (lib/commercial/job-invoice.ts) writes them, plus the
 *   data-heal renumbering of legacy numbers on jobs that never had an invoice,
 *   and voiding (lib/commercial/invoice-stock.ts), which clears them so the
 *   job is invoiced again under a new number (owner 2026-12-08).
 *
 * The admin demo-data seeder writes all of them for demo jobs.
 *
 * This scans every job write in app/ and lib/ for those fields.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";

const SEEDER = "app/api/admin/seed-demo-finance/route.ts";

// `field` finds the fact in the data of a job write; `assigned` finds it set
// on an object that is later written (data.clientPaid = ...).
const FACTS: Array<{ name: string; field: RegExp; assigned: RegExp; writers: string[] }> = [
  {
    name: "client paid",
    field: /\bclientPaid(At|ById)?\s*:/,
    assigned: /\.clientPaid(At|ById)?\s*=(?!=)/,
    writers: ["lib/commercial/payment-sync.ts", SEEDER],
  },
  {
    name: "technician paid",
    field: /\bexternalPaid(At|ById)?\s*:/,
    assigned: /\.externalPaid(At|ById)?\s*=(?!=)/,
    writers: ["lib/commercial/technician-payouts.ts", SEEDER],
  },
  {
    name: "invoice number",
    field: /\binvoice(Number|IssuedAt)\s*[:,}]/,
    assigned: /\bdata\.invoice(Number|IssuedAt)\s*=(?!=)/,
    writers: ["lib/commercial/job-invoice.ts", "lib/document-number-heal.ts", "lib/commercial/invoice-stock.ts", SEEDER],
  },
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** The `data` argument of each job.update/updateMany/upsert/create call. */
function jobWrites(source: string): string[] {
  const out: string[] = [];
  const re = /\bjob\.(update|updateMany|upsert|create|createMany)\(/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    const start = i;
    for (; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")" && --depth === 0) break;
    }
    const call = source.slice(start, i + 1);
    // Only the data being written, not the where clause or the select.
    const dataAt = call.search(/\b(data|create|update)\s*:/);
    out.push(dataAt >= 0 ? call.slice(dataAt) : "");
  }
  return out;
}

const SOURCES = [...files("app"), ...files("lib")].map((file) => {
  const source = readFileSync(file, "utf8");
  return { file, source, writes: jobWrites(source) };
});

describe("each job billing fact has one writer", () => {
  for (const fact of FACTS) {
    it(fact.name, () => {
      const allowed = new Set(fact.writers);
      const offenders = SOURCES.filter(
        ({ file, source, writes }) => !allowed.has(file) && (writes.some((w) => fact.field.test(w)) || fact.assigned.test(source)),
      ).map((s) => s.file);
      expect(offenders).toEqual([]);
    });
  }
});
