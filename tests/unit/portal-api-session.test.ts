import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { portalDirectInvoiceWhere } from "@/lib/portal/invoices";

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
    const quotation = readFileSync(join(root, "app/api/portal/quotation/[ref]/route.ts"), "utf8");
    expect(quotation).toContain('notIn: ["DRAFT", "VOID"]');
    // The quotation itself, not the job's bill, and only this customer's.
    expect(quotation).toContain("renderQuotationPdf(session.org.id, quotation.id)");
    expect(quotation).not.toContain("generateQuotationBuffer");
    expect(quotation).toContain("{ clientId: session.client.id }, { job: { clientId: session.client.id } }");
    const invoice = readFileSync(join(root, "app/api/portal/invoice/[jobId]/route.ts"), "utf8");
    expect(invoice).toContain('job.invoice.status === "DRAFT" || job.invoice.status === "VOID"');
  });

  test("an invoice with no repair is offered only to its own client, and never as a draft or voided", () => {
    const where = portalDirectInvoiceWhere("org_a", "client_a");
    expect(where).toEqual({ orgId: "org_a", clientId: "client_a", jobId: null, status: { notIn: ["DRAFT", "VOID"] } });
    // The page and the download share that one rule.
    for (const file of ["app/api/portal/invoice-pdf/[invoiceId]/route.ts", "app/(portal)/portal/documents/page.tsx"]) {
      expect(readFileSync(join(root, file), "utf8")).toContain("portalDirectInvoiceWhere(");
    }
  });
});
