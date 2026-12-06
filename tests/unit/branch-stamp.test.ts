import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "bun:test";

/**
 * Every record that belongs to a branch is given one when it is made
 * (ADR-012). A create that leaves the branch out makes a record that
 * branch-limited staff cannot see, and nothing else would notice.
 */
const BRANCH_OWNED = [
  "job", "sale", "quotation", "invoice", "payment", "receipt", "refund", "creditNote", "deliveryNote",
  "expense", "expensePayment", "lead", "fieldVisit", "stockCount", "stockLocation", "stockTransfer",
  "goodsReceived", "supplierBill", "supplierPayment", "purchaseRequest", "purchaseOrder", "complaint",
  "repairRequest", "warrantyClaim",
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The text of a call, from its opening bracket to the matching close. */
function callText(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "(") depth += 1;
    if (source[i] === ")") depth -= 1;
    if (depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

test("every create of a branch-owned record sets its branch", () => {
  const pattern = new RegExp(`\\.(${BRANCH_OWNED.join("|")})\\.(create|createMany|upsert)\\(`, "g");
  const missing: string[] = [];
  for (const file of [...sourceFiles("app"), ...sourceFiles("lib")]) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(pattern)) {
      const call = callText(source, match.index + match[0].length - 1);
      if (!/\bbranchId\b/.test(call)) {
        missing.push(`${file}:${source.slice(0, match.index).split("\n").length} ${match[1]}.${match[2]}`);
      }
    }
  }
  expect(missing).toEqual([]);
});
