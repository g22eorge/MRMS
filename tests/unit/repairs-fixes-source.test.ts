import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";

// Source-text guards for repairs / clients / portal fixes that need a request
// context (session, redirect) to exercise directly.
const read = (path: string) => readFileSync(path, "utf8");

describe("job payments use the org base currency", () => {
  const src = read("components/jobs/JobDetailTabs.tsx");
  it("has no hard-coded UGX", () => {
    expect(src).not.toContain("UGX");
    expect(src).toContain('<input type="hidden" name="currency" value={orgBaseCurrency} />');
  });
  it("running balances subtract what was credited", () => {
    expect(src).toContain("const balance = billAmount - clientCredited - runningPaid;");
    expect(src).toContain("balance: billAmount - clientCredited - runningPaid");
    expect(src).not.toMatch(/billAmount - runningPaid/);
  });
});

describe("payout follow-ups", () => {
  const actions = read("app/(app)/payout-followups/actions.ts");
  it("records the payment in the invoice currency with a rate", () => {
    expect(actions).not.toContain("const currency = getAppCurrency();");
    // The shared recorder works in the invoice's currency at its rate (#27).
    expect(actions).toContain("recordInvoicePayment(tx, {");
    const recorder = read("lib/commercial/invoice-payments.ts");
    expect(recorder).toContain("normalizeCurrency(invoice.currency, baseCurrency)");
    expect(recorder).toContain("invoice.exchangeRateToBase");
  });
  it("does not fail silently", () => {
    expect(actions).not.toContain('user.role !== "ADMIN") return;');
    expect(actions).not.toContain('invoice.status === "VOID") return;');
  });
  it("page and export pass the org base currency into documentOwed", () => {
    const page = read("app/(app)/payout-followups/page.tsx");
    const exp = read("app/api/payout-followups/export/route.ts");
    expect(page).toContain("const currency = org.baseCurrency;");
    expect(page).not.toContain("getAppCurrency");
    expect(page).not.toContain("toLocaleDateString()");
    expect(exp).toContain("documentOwed(r, org.baseCurrency)");
    expect(exp).not.toContain("getAppCurrency");
  });
});

describe("portal receipt balance", () => {
  const src = read("app/api/portal/receipt/[paymentId]/route.ts");
  it("uses documentOwed with credit notes", () => {
    expect(src).toContain("documentOwed(parentDoc, session.org.baseCurrency)");
    expect(src.match(/creditNotes: \{ select: CREDIT_NOTE_AMOUNT_SELECT \}/g)?.length).toBe(2);
    expect(src).not.toContain("docTotal - docPaid");
  });
});

describe("portal staff replies", () => {
  it("are limited to ADMIN, OPS and FRONT_DESK", () => {
    const src = read("app/(app)/jobs/[id]/portal-message-actions.ts");
    expect(src).toContain('["ADMIN", "OPS", "FRONT_DESK"]');
    expect(src).toContain("PORTAL_REPLY_ROLES.includes(user.role)");
    const page = read("app/(app)/jobs/[id]/page.tsx");
    expect(page).toContain("{canReplyPortal ? (");
  });
});

describe("public complaint page", () => {
  it("names the job's own shop", () => {
    const src = read("app/(public)/feedback/page.tsx");
    expect(src).toContain("prisma.organization");
    // Before a job is known: Eagle Info on the care site, no shop on Duukar's.
    expect(src).toContain("orgName ?? (isCareDomain(");
    expect(src).not.toContain("Eagle Info Repair");
  });
});

describe("portal quote approval", () => {
  const src = read("app/(portal)/portal/repairs/[id]/actions.ts");
  it("approves the job in the same transaction", () => {
    expect(src).toContain("prisma.$transaction");
    expect(src).toContain("data: { clientApproved: true, approvalDate: now }");
    expect(src).toContain("where: { id: quotation.jobId, orgId: org.id, clientId: client.id }");
  });
  it("does not drop a message or approval silently", () => {
    expect(src).not.toContain("if (recentCount >= 3) return;");
    expect(src).not.toContain("if (!quotation) return;");
  });
});

describe("send statement", () => {
  it("reports success or failure", () => {
    const src = read("app/(app)/clients/[id]/page.tsx");
    expect(src).toContain("const sent = await shareStatementDocument(");
    expect(src).toMatch(/redirect\(sent\s*\?\s*flash\(/);
  });
});

describe("assessment actions", () => {
  it("check job access and put warranty behind approval", () => {
    const src = read("app/(app)/jobs/[id]/assessment-actions.ts");
    expect(src).toContain("canManageJobAssessment(");
    expect(src).toContain('await requireStaff(jobId, "approve")');
    expect(src).not.toContain("await requireStaff();");
  });
});

describe("job PDFs for internal technicians", () => {
  for (const path of ["app/api/jobs/[id]/quotation/route.ts", "app/api/jobs/[id]/job-card/route.ts"]) {
    // Owner decision, 2026-12-03: any job in the organisation, not only their own.
    it(`${path} is not limited to assigned jobs, and stays scoped to the organisation`, () => {
      const src = read(path);
      expect(src).not.toContain("assignedToId: user.id");
      expect(src).toContain("requireOrgSession()");
      // The org is passed to the lookup or to the renderer on every path.
      expect(src).toMatch(/\n\s+orgId,\n|generateQuotationBuffer\(id, user\.name, user\.role, orgId\)/);
    });
  }
});

describe("portal complaints list", () => {
  it("links to the repair itself and formats the date in EAT", () => {
    const src = read("app/(portal)/portal/complaints/page.tsx");
    expect(src).toContain("href={`/portal/repairs/${c.job.id}`}");
    expect(src).not.toContain("toLocaleDateString()");
  });
});
