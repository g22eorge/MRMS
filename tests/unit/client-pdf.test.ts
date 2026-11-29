import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "bun:test";

import { fetchPdf, isPdfRoute, isPrintPageRoute } from "@/lib/pdf/client-pdf";

const ORIGIN = "https://care.example.test";

describe("document links from the iPhone home-screen app", () => {
  it("recognises every document and export address", () => {
    for (const path of [
      "/api/jobs/j1/invoice", "/api/jobs/j1/quotation", "/api/jobs/j1/job-card", "/api/jobs/j1/assessment-pdf",
      "/api/invoices/i1/pdf?inline=1", "/api/payments/p1/receipt", "/api/sales/s1/receipt",
      "/api/quotations/q1", "/api/credit-notes/c1", "/api/delivery-notes/d1", "/api/refunds/r1",
      "/api/clients/c1/statement", "/api/portal/assessment/j1", "/api/portal/invoice/j1",
      "/api/portal/quotation/j1", "/api/portal/receipt/p1", "/api/portal/statement",
      "/api/reports/export?type=invoices", "/api/procurement/export?type=purchase-orders", "/api/workspace/export",
    ]) {
      expect(isPdfRoute(path, ORIGIN)).toBe(true);
    }
  });

  it("leaves pages, other API routes and other sites alone", () => {
    for (const path of ["/jobs/j1", "/api/invoices/i1/actions", "/api/jobs/j1", "/api/health", "https://wa.me/?text=hi"]) {
      expect(isPdfRoute(path, ORIGIN)).toBe(false);
    }
  });

  it("opens procurement print pages inside the app", () => {
    for (const kind of ["purchase-request", "purchase-order", "goods-received", "supplier-bill"]) {
      expect(isPrintPageRoute(`/api/procurement/documents/${kind}/x1`, ORIGIN)).toBe(true);
      expect(isPdfRoute(`/api/procurement/documents/${kind}/x1`, ORIGIN)).toBe(false);
    }
    expect(isPrintPageRoute("/api/procurement/export?type=purchase-orders", ORIGIN)).toBe(false);
  });

  it("is mounted once for the whole app, portal included", () => {
    expect(readFileSync("app/layout.tsx", "utf8")).toContain("<PdfLinkHandler />");
  });

  it("keeps the service worker away from documents", () => {
    expect(readFileSync("public/sw.js", "utf8")).toContain('pathname.startsWith("/api/")) return;');
  });

  it("shares the file, never the sign-in-only link", () => {
    const share = readFileSync("components/shared/ShareButton.tsx", "utf8");
    expect(share).toContain("requestPdf(url, { share: true })");
    expect(share).not.toContain("navigator.share({ url })");
  });
});

describe("fetchPdf", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const respond = (body: BodyInit, init: ResponseInit) => {
    globalThis.fetch = (async () => new Response(body, init)) as unknown as typeof fetch;
  };

  it("returns the file under the server's name", async () => {
    respond("%PDF-1.4", { headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="INV-0001.pdf"' } });
    const result = await fetchPdf("/api/invoices/i1/pdf");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.name).toBe("INV-0001.pdf");
      expect(result.file.type).toBe("application/pdf");
    }
  });

  it("makes a document number safe to save as a file name", async () => {
    respond("%PDF-1.4", { headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="quotation-EIS/2026/0059.pdf"' } });
    const result = await fetchPdf("/api/jobs/j1/quotation");
    expect(result.ok && result.file.name).toBe("quotation-EIS-2026-0059.pdf");
  });

  it("names a CSV export", async () => {
    respond("a,b\n1,2", { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="stock.csv"' } });
    const result = await fetchPdf("/api/reports/export?type=inventory-stock");
    expect(result.ok && result.file.name).toBe("stock.csv");
  });

  it("passes the server's own error through", async () => {
    respond(JSON.stringify({ error: "Complete the diagnosis first." }), { status: 409, headers: { "content-type": "application/json" } });
    expect(await fetchPdf("/api/jobs/j1/assessment-pdf")).toEqual({ ok: false, error: "Complete the diagnosis first." });
  });

  it("treats a sign-in page as a lapsed session, not a document", async () => {
    respond("<html>Sign in</html>", { status: 401, headers: { "content-type": "text/html" } });
    expect(await fetchPdf("/api/jobs/j1/invoice")).toEqual({ ok: false, error: "Your session has ended. Sign in again." });
  });

  it("says so when there is no connection", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const result = await fetchPdf("/api/jobs/j1/invoice");
    expect(result.ok).toBe(false);
  });
});
