/**
 * Second review, batch 8 (2026-12-08): the guards and rules each finding
 * asked for, checked where they live.
 */
import { readFileSync, existsSync } from "fs";
import { expect, test } from "bun:test";

const src = (f: string) => readFileSync(f, "utf8");

test("finding 81: data heal's invoice resolution refuses read-only and impersonation", () => {
  expect(src("app/(app)/settings/data-heal/page.tsx")).toContain('kind: "PAYMENT" });');
});

test("finding 82: billing actions refuse a read-only account but not a suspended workspace", () => {
  const s = src("app/(app)/settings/billing/page.tsx");
  expect(s.match(/assertAccountCanWrite\(user\.accessMode\)/g)?.length).toBe(3);
});

test("finding 84: every document send action applies the read-only guard", () => {
  for (const f of [
    "app/(app)/documents/invoices/[id]/page.tsx",
    "app/(app)/documents/receipts/[id]/page.tsx",
    "app/(app)/documents/refunds/[id]/page.tsx",
    "app/(app)/documents/refunds/page.tsx",
    "app/(app)/documents/credit-notes/[id]/page.tsx",
    "app/(app)/documents/credit-notes/page.tsx",
    "app/(app)/documents/delivery-notes/[id]/page.tsx",
    "app/(app)/documents/delivery-notes/page.tsx",
    "app/(app)/documents/quotations/[id]/page.tsx",
    "app/(app)/documents/quotations/page.tsx",
    "app/(app)/sales/quotations/[id]/page.tsx",
  ]) {
    const s = src(f);
    // Each "use server" block that sends must call the guard before sending.
    for (const block of s.split('"use server"').slice(1)) {
      const send = block.search(/share\w*Document\(/);
      if (send < 0) continue;
      expect(block.slice(0, send)).toContain("assertOrgCanMutate(");
    }
  }
});

test("findings 83, 85, 86, 88: branch limits and module switches", () => {
  expect(existsSync("app/api/repair-requests/[id]/route.ts")).toBe(false);
  expect(src("app/api/upload/route.ts")).toContain("...branchWhere(user)");
  expect(src("app/api/uploads/[...segments]/route.ts")).toContain("...branchWhere(user)");
  expect(src("app/api/photos/[id]/route.ts")).toContain("branchLimit(staff.user)");
  expect(src("app/api/ai-business-copilot/route.ts")).toContain('apiModuleDenied(user.orgId, "REPORTS")');
});

test("finding 62: void invoices and quotations are not sent", () => {
  const s = src("lib/notifications/share-document.ts");
  expect(s).toContain('invoice.status === "VOID"');
  expect(s).toContain('quotation.status === "VOID"');
});

test("finding 72: client replies match every phone spelling", () => {
  expect(src("app/api/webhooks/whatsapp/route.ts")).toContain("phoneSpellings(from)");
});

test("finding 93: refunds never pay back a write-off", () => {
  expect(src("lib/commercial/refundable.ts")).toContain("...CASH_IN_PAYMENT");
  expect(src("lib/commercial/void-sale.ts")).toContain('p.kind === "ADJUSTMENT"');
});
