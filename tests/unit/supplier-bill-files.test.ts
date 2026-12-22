/** The supplier's invoice kept with a bill: what is accepted, and who may read it. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { BILL_FILE_MAX_BYTES, BILL_FILE_TYPES, hasValidBillFileSignature } from "@/lib/upload-limits";
import { fileSizeLabel } from "@/lib/procurement/bill-files";
import { ORG_SCOPED_MODELS } from "@/lib/org-scoped-models";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("a bill file", () => {
  test("is a PDF or a picture, up to 10 MB", () => {
    expect([...BILL_FILE_TYPES].sort()).toEqual(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
    expect(BILL_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  test("must really be what it says", () => {
    expect(hasValidBillFileSignature("application/pdf", bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe(true);
    expect(hasValidBillFileSignature("application/pdf", bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c))).toBe(false);
    expect(hasValidBillFileSignature("image/png", bytes(0x89, 0x50, 0x4e, 0x47))).toBe(true);
    expect(hasValidBillFileSignature("image/jpeg", bytes(0x25, 0x50, 0x44, 0x46))).toBe(false);
  });

  test("shows its size in words", () => {
    expect(fileSizeLabel(200)).toBe("1 KB");
    expect(fileSizeLabel(240 * 1024)).toBe("240 KB");
    expect(fileSizeLabel(1.4 * 1024 * 1024)).toBe("1.4 MB");
  });

  test("is a business record, scoped to its organisation", () => {
    expect(ORG_SCOPED_MODELS.has("SupplierBillFile")).toBe(true);
  });
});

describe("who may add or read one", () => {
  const upload = readFileSync("app/api/procurement/bill-files/route.ts", "utf8");
  const read = readFileSync("app/api/procurement/bill-files/[id]/route.ts", "utf8");
  const actions = readFileSync("app/(app)/inventory/supplier-bills/actions.ts", "utf8");

  test("the same people as the bill, in its business and branch", () => {
    for (const src of [upload, read]) {
      expect(src).toContain('apiModuleDenied(orgId, "PURCHASE_ORDERS")');
      expect(src).toContain("can.manageInventory(user)");
      expect(src).toContain("branchWhere(user)");
    }
    expect(read).toContain("where: { id, orgId, bill: { orgId, ...branchWhere(user) } }");
    expect(actions).toContain("where: { id, orgId, bill: { orgId, ...branchWhere(user) } }");
  });

  test("adding refuses a read-only workspace and is rate limited", () => {
    expect(upload).toContain("assertOrgCanMutate(");
    expect(upload).toContain("rateLimit.upload(user.id)");
  });

  test("a file is served as itself, never sniffed into a page", () => {
    expect(read).toContain('"x-content-type-options": "nosniff"');
    expect(read).toContain('"content-type": file.mimeType');
  });
});
