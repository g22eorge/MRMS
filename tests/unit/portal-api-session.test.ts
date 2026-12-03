import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe("portal API routes", () => {
  test("none reads the session without the temporary-password rule", () => {
    const offenders = walk(join(root, "app", "api")).filter((file) => /\bgetPortalSession\b/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  test("the route helper refuses a login that must change its password", () => {
    const source = readFileSync(join(root, "lib", "portal-auth.ts"), "utf8");
    const fn = source.slice(source.indexOf("export async function getPortalApiSession"));
    expect(fn.slice(0, 300)).toContain("ctx.portalUser.mustChangePassword) return null");
  });

  test("document downloads follow the page: nothing for a draft or voided document", () => {
    const quotation = readFileSync(join(root, "app/api/portal/quotation/[jobId]/route.ts"), "utf8");
    expect(quotation).toContain('notIn: ["DRAFT", "VOID"]');
    const invoice = readFileSync(join(root, "app/api/portal/invoice/[jobId]/route.ts"), "utf8");
    expect(invoice).toContain('job.invoice.status === "DRAFT" || job.invoice.status === "VOID"');
  });
});
