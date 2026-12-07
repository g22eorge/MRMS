import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DocumentFilterBar } from "@/components/documents/DocumentFilterBar";
import { prisma } from "@/lib/prisma";
import { resolveBranchView } from "@/lib/reports/branch-view";

// ADR-012 on the document lists: someone who sees every branch may pick one
// with ?branch=<id> (as on the Jobs list); someone limited to a branch keeps
// seeing their own whatever the link says. A picked branch is only a view: the
// server actions and the record pickers for new documents keep the person's
// own limit (branchWhere(user) / recordOnUserBranch).

const stamp = Date.now();
const orgId = `org_bpd_${stamp}`;
const otherOrgId = `org_bpd_x_${stamp}`;
const northId = `br_bpn_${stamp}`;
const southId = `br_bps_${stamp}`;
const otherBranchId = `br_bpx_${stamp}`;
const invNorth = `inv_bpn_${stamp}`;
const invSouth = `inv_bps_${stamp}`;
const payNorth = `pay_bpn_${stamp}`;
const paySouth = `pay_bps_${stamp}`;

const admin = { role: "ADMIN", branchId: northId };
const unplaced = { role: "OPS", branchId: null };
const limited = { role: "OPS", branchId: northId };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Branch picker documents", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Another business", slug: otherOrgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.branch.create({ data: { id: otherBranchId, orgId: otherOrgId, name: "Elsewhere", isDefault: true } });
  await prisma.invoice.createMany({
    data: [
      { id: invNorth, orgId, branchId: northId, invoiceNumber: `T-BPD-N-${stamp}`, totalAmount: 100 },
      { id: invSouth, orgId, branchId: southId, invoiceNumber: `T-BPD-S-${stamp}`, totalAmount: 200 },
    ],
  });
  await prisma.payment.createMany({
    data: [
      { id: payNorth, orgId, branchId: northId, invoiceId: invNorth, amount: 50 },
      { id: paySouth, orgId, branchId: southId, invoiceId: invSouth, amount: 70 },
    ],
  });
});

afterAll(async () => {
  await prisma.payment.deleteMany({ where: { orgId } });
  await prisma.invoice.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

type Viewer = { role: string; branchId?: string | null };

// The list where of the invoices and receipts pages: { orgId, ...branchView.where }.
async function listed(user: Viewer, picked: string | null) {
  const view = await resolveBranchView(orgId, user, picked);
  const invoices = await prisma.invoice.findMany({ where: { orgId, ...view.where }, select: { id: true } });
  const payments = await prisma.payment.findMany({ where: { orgId, ...view.where }, select: { id: true } });
  return {
    picked: view.picked,
    showPicker: view.showPicker,
    invoices: invoices.map((r) => r.id).sort(),
    payments: payments.map((r) => r.id).sort(),
  };
}

describe("document lists follow a picked branch", () => {
  test("someone who sees every branch sees all of them with no pick, and the picker", async () => {
    for (const user of [admin, unplaced]) {
      expect(await listed(user, null)).toEqual({
        picked: null,
        showPicker: true,
        invoices: [invNorth, invSouth].sort(),
        payments: [payNorth, paySouth].sort(),
      });
    }
  });

  test("picking a branch narrows the list to it", async () => {
    expect(await listed(admin, southId)).toEqual({ picked: southId, showPicker: true, invoices: [invSouth], payments: [paySouth] });
    expect(await listed(unplaced, northId)).toEqual({ picked: northId, showPicker: true, invoices: [invNorth], payments: [payNorth] });
  });

  test("an unknown branch, or another business's, means all branches", async () => {
    expect((await listed(admin, "no_such_branch")).invoices).toEqual([invNorth, invSouth].sort());
    expect((await listed(admin, otherBranchId)).picked).toBeNull();
    expect((await listed(admin, otherBranchId)).invoices).toEqual([invNorth, invSouth].sort());
  });

  test("a limited person keeps their own branch whatever the link says, and gets no picker", async () => {
    for (const picked of [null, southId, northId]) {
      expect(await listed(limited, picked)).toEqual({ picked: null, showPicker: false, invoices: [invNorth], payments: [payNorth] });
    }
  });
});

describe("DocumentFilterBar keeps the branch without counting it as a filter", () => {
  test("period chips, the search form and Reset all keep keepQuery", () => {
    const html = renderToStaticMarkup(
      createElement(DocumentFilterBar, {
        basePath: "/documents/refunds",
        q: "sam",
        period: "all",
        searchPlaceholder: "Search",
        extraQuery: { method: "CASH" },
        keepQuery: { branch: "br_1" },
      }),
    );
    expect(html).toContain('href="/documents/refunds?method=CASH&amp;branch=br_1&amp;period=this_month&amp;q=sam"');
    expect(html).toContain('<input type="hidden" name="branch" value="br_1"/>');
    expect(html).toContain('href="/documents/refunds?branch=br_1"');
  });

  test("a branch alone does not show Reset", () => {
    const html = renderToStaticMarkup(
      createElement(DocumentFilterBar, {
        basePath: "/documents/refunds",
        q: "",
        period: "all",
        searchPlaceholder: "Search",
        keepQuery: { branch: "br_1" },
      }),
    );
    expect(html).not.toContain(">Reset<");
  });
});

// The pages build their queries inline, so the rest is read from the source.
const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

type PageSpec = {
  rel: string;
  /** Text that shows the list query (and its counts) use the picked view. */
  listUses: RegExp[];
  /** The Export link carries the branch. */
  exportCarries: RegExp;
  /** Record pickers for new documents that must keep the person's own limit. */
  pickersKeepLimit: RegExp[];
};

const PAGES: PageSpec[] = [
  {
    rel: "app/(app)/documents/invoices/page.tsx",
    listUses: [/const where: Prisma\.InvoiceWhereInput = \{ \.\.\.branchView\.where,/],
    exportCarries: /\/api\/reports\/export\?type=invoices\$\{branchQuery\(branchView\)\}/,
    pickersKeepLimit: [/lead\s*\.findMany\(\{\s*where: \{ orgId: user\.orgId, \.\.\.branchWhere\(user\)/, /job\s*\.findMany\(\{\s*where: \{ orgId: user\.orgId, \.\.\.branchWhere\(user\)/],
  },
  {
    rel: "app/(app)/documents/quotations/page.tsx",
    listUses: [
      /const where: Prisma\.QuotationWhereInput = \{ orgId: user\.orgId, \.\.\.branchView\.where,/,
      /const kpiWhere: Prisma\.QuotationWhereInput = \{ orgId: user\.orgId, \.\.\.branchView\.where,/,
    ],
    exportCarries: /type: "quotations",[^\n]*branch: branchView\.picked/,
    pickersKeepLimit: [/db\.lead\.findMany\(\{ where: \{ orgId: user\.orgId, \.\.\.branchWhere\(user\)/, /db\.job\.findMany\(\{ where: \{ orgId: user\.orgId, \.\.\.branchWhere\(user\)/],
  },
  {
    rel: "app/(app)/documents/receipts/page.tsx",
    listUses: [/const paymentsWhere = \{\s*orgId,\s*\.\.\.branchView\.where,/, /prisma\.payment\.count\(\{ where: \{ orgId, \.\.\.branchView\.where,/],
    exportCarries: /type: "payments",[^\n]*branch: branchView\.picked/,
    pickersKeepLimit: [/db\.invoice\.findMany\(\{\s*where: \{ \.\.\.branchWhere\(user\)/, /prisma\.sale\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/],
  },
  {
    rel: "app/(app)/documents/refunds/page.tsx",
    listUses: [
      /const baseWhere: Prisma\.RefundWhereInput = \{ orgId, \.\.\.branchView\.where \};/,
      /prisma\.refund\.aggregate\(\{\s*where: \{ orgId, \.\.\.branchView\.where \},/,
      /where: \{ orgId, \.\.\.branchView\.where, invoiceId: \{ not: null \} \}/,
      /where: \{ orgId, \.\.\.branchView\.where, saleId: \{ not: null \} \}/,
    ],
    exportCarries: /type: "refunds",[^\n]*branch: branchView\.picked/,
    pickersKeepLimit: [
      /prisma\.invoice\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/,
      /prisma\.sale\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/,
      /prisma\.creditNote\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\) \}/,
    ],
  },
  {
    rel: "app/(app)/documents/credit-notes/page.tsx",
    listUses: [/const creditNotesWhere = \{\s*orgId,\s*\.\.\.branchView\.where,/],
    exportCarries: /type: "credit-notes",[^\n]*branch: branchView\.picked/,
    pickersKeepLimit: [/prisma\.sale\.findMany\(\{[\s\S]{0,400}?where: \{ orgId, \.\.\.branchWhere\(user\)/, /prisma\.invoice\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/],
  },
  {
    rel: "app/(app)/documents/delivery-notes/page.tsx",
    listUses: [
      /const commonWhere: Prisma\.DeliveryNoteWhereInput = \{ orgId, \.\.\.branchView\.where \};/,
      /prisma\.deliveryNote\.count\(\{ where: \{ orgId, \.\.\.branchView\.where \} \}\)/,
    ],
    exportCarries: /type: "delivery-notes",[^\n]*branch: branchView\.picked/,
    pickersKeepLimit: [/prisma\.invoice\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/, /prisma\.sale\.findMany\(\{\s*where: \{ orgId, \.\.\.branchWhere\(user\)/],
  },
];

/** The bodies of the page's inline server actions ("use server" functions). */
function serverActionBodies(text: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = [];
  const re = /async function (\w+)\([^)]*\)[^{]*\{\s*"use server";/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 0;
    let i = text.indexOf("{", m.index);
    const start = i;
    for (; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}" && --depth === 0) break;
    }
    out.push({ name: m[1], body: text.slice(start, i + 1) });
  }
  return out;
}

describe("source: each document list takes ?branch=", () => {
  for (const page of PAGES) {
    describe(page.rel, () => {
      const text = read(page.rel);

      test("resolves the branch view from the branch parameter", () => {
        expect(text).toMatch(/const branchView = await resolveBranchView\(/);
      });

      test("the list query and its counts use the picked view", () => {
        for (const re of page.listUses) expect({ re: String(re), found: re.test(text) }).toEqual({ re: String(re), found: true });
      });

      test("shows the picker only when the view says so", () => {
        expect(text).toMatch(/\{branchView\.showPicker \? \(\s*<div className="flex justify-end max-sm:justify-stretch">\s*<BranchPicker options=\{branchView\.options\} value=\{branchView\.picked\} className="max-sm:flex-1" \/>/);
      });

      test("paging keeps the branch", () => {
        expect(text).toMatch(/branch: branchView\.picked \?\? "",?\s*\};/);
      });

      test("the Export link carries the branch", () => {
        expect(text).toMatch(page.exportCarries);
      });

      test("server actions keep the person's own limit, never the picked view", () => {
        const actions = serverActionBodies(text);
        expect(actions.length).toBeGreaterThan(0);
        for (const { name, body } of actions) {
          expect({ name, usesView: /branchView/.test(body) }).toEqual({ name, usesView: false });
        }
        expect(actions.some(({ body }) => /branchWhere\(user\)|recordOnUserBranch\(/.test(body))).toBe(true);
      });

      test("record pickers for new documents keep the person's own limit", () => {
        for (const re of page.pickersKeepLimit) expect({ re: String(re), found: re.test(text) }).toEqual({ re: String(re), found: true });
      });
    });
  }

  test("pages on DocumentFilterBar hand it the branch to keep", () => {
    for (const rel of ["app/(app)/documents/refunds/page.tsx", "app/(app)/documents/credit-notes/page.tsx", "app/(app)/documents/delivery-notes/page.tsx"]) {
      expect({ rel, keeps: /keepQuery=\{\{ branch: branchView\.picked \?\? "" \}\}/.test(read(rel)) }).toEqual({ rel, keeps: true });
    }
  });

  test("pages on DocListToolbar pass the branch through its hidden fields", () => {
    expect(read("app/(app)/documents/quotations/page.tsx")).toMatch(/hidden=\{\{[^}]*branch: branchView\.picked \?\? ""/);
    expect(read("app/(app)/documents/receipts/page.tsx")).toMatch(/hidden=\{\{[^}]*branch: branchView\.picked \?\? ""/);
    // Invoices builds `keep` (its tabs and hidden fields) with the branch in it.
    expect(read("app/(app)/documents/invoices/page.tsx")).toMatch(/const keep: Record<string, string> = \{[\s\S]*?branch: branchView\.picked \?\? "",\s*\};/);
  });
});
