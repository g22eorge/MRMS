import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { planProductImport } from "@/lib/import/products";

const col = { name: 0, sku: 1, unitCost: 2, sellingPrice: 3, qtyOnHand: 4, category: 5 };

describe("deciding what a product file would do", () => {
  it("plans every good line and continues the organisation's code series", () => {
    const plan = planProductImport({
      col,
      existing: [{ sku: "SKU-0007", name: "Charger" }, { sku: "ABC", name: "Cable" }],
      lines: [
        ["Screen", "", "1,000", "1500", "3.9", "Parts"],
        ["Battery", "BAT-1", "", "", "", ""],
        ["Case", "", "", "", "0", ""],
      ],
    });
    expect(plan.status).toBe("READY");
    if (plan.status !== "READY") return;
    expect(plan.products.map((p) => p.sku)).toEqual(["SKU-0008", "BAT-1", "SKU-0009"]);
    expect(plan.products[0]).toMatchObject({ line: 2, unitCost: 1000, sellingPrice: 1500, openingQty: 3, category: "Parts" });
    expect(plan.products[1]).toMatchObject({ unitCost: null, sellingPrice: null, openingQty: 0 });
  });

  it("skips lines already in stock or repeated in the file, without failing the file", () => {
    const plan = planProductImport({
      col,
      existing: [{ sku: "ABC", name: "Cable" }],
      lines: [["Cable", "", "", "", "", ""], ["Other", "abc", "", "", "", ""], ["", "", "", "", "", ""], ["New", "", "", "", "", ""], ["new", "", "", "", "", ""]],
    });
    expect(plan.status).toBe("READY");
    if (plan.status !== "READY") return;
    expect(plan.products.map((p) => p.name)).toEqual(["New"]);
    expect(plan.skipped.map((s) => s.line)).toEqual([2, 3, 4, 6]);
  });

  it("refuses the whole file when any line has a negative cost, price or quantity", () => {
    const plan = planProductImport({
      col,
      existing: [],
      lines: [["Good", "", "10", "20", "1", ""], ["Bad", "", "-5", "20", "-1", ""], ["Worse", "", "5", "-20", "", ""]],
    });
    expect(plan).toEqual({
      status: "INVALID",
      problems: [
        { line: 3, reason: "Negative cost and quantity" },
        { line: 4, reason: "Negative price" },
      ],
    });
  });

  it("keeps a barcode apart from the code, and refuses one the spreadsheet shortened", () => {
    const withBarcode = { ...col, barcode: 6, wholesalePrice: 7 };
    const plan = planProductImport({
      col: withBarcode,
      existing: [{ sku: "A", name: "Sugar", barcode: "111" }],
      lines: [["Salt", "", "", "500", "", "", "600 123", "450"], ["Sugar 2kg", "", "", "", "", "", "111", ""]],
    });
    if (plan.status !== "READY") throw new Error("expected READY");
    expect(plan.products).toHaveLength(1);
    expect(plan.products[0]).toMatchObject({ sku: "SKU-0001", barcode: "600123", wholesalePrice: 450 });
    expect(plan.skipped).toEqual([{ line: 3, reason: "Barcode 111 already exists" }]);
    expect(planProductImport({ col: withBarcode, existing: [], lines: [["Salt", "", "", "", "", "", "6.00E+12", ""]] })).toMatchObject({
      status: "INVALID", problems: [{ line: 2 }],
    });
  });

  it("never hands out a code the file itself uses later", () => {
    const plan = planProductImport({
      col,
      existing: [],
      lines: [["A", "SKU-0001", "", "", "", ""], ["B", "", "", "", "", ""]],
    });
    if (plan.status !== "READY") throw new Error("expected READY");
    expect(plan.products.map((p) => p.sku)).toEqual(["SKU-0001", "SKU-0002"]);
  });
});

describe("the import action", () => {
  const src = readFileSync("app/(app)/settings/data/actions.ts", "utf8");
  const action = src.slice(src.indexOf("export async function importProductsAction"));

  it("writes every item in one transaction and records the import once", () => {
    expect(action.match(/prisma\.\$transaction\(/g)?.length).toBe(1);
    expect(action.indexOf("for (const product of products)")).toBeGreaterThan(action.indexOf("prisma.$transaction("));
    expect(action.match(/PRODUCTS_IMPORTED/g)?.length).toBe(1);
  });

  it("refuses an invalid file, and one that does not fit the plan, before writing", () => {
    expect(action.indexOf('plan.status === "INVALID"')).toBeLessThan(action.indexOf("prisma.$transaction("));
    expect(action.indexOf("products.length > room")).toBeLessThan(action.indexOf("prisma.$transaction("));
  });
});
