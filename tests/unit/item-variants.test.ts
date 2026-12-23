/** ADR-015: sizes and colours are ordinary items in one group. */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { addVariants, loadVariants, VariantRefused } from "@/lib/inventory/item-group";
import { parseOptionValues, usedOptionValues, variantCombinations } from "@/lib/inventory/variant-text";
import { createOrg, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrg: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "variants")).id;
  otherOrg = (await createOrg(db, "variants-other")).id;
});
afterAll(teardownTestDb);

const shirt = async () =>
  (await db.part.create({
    data: { orgId, sku: `V-${Date.now()}-${Math.random()}`, name: "T-shirt", sellingPrice: 20_000, unitCost: 9_000, wholesalePrice: 15_000, wholesaleMinQty: 12, category: "Clothes", taxable: false, barcode: `B${Math.random()}`, qtyOnHand: 7 },
  })).id;
const add = (partId: string, params: Partial<Parameters<typeof addVariants>[1]>) =>
  db.$transaction((tx) => addVariants(tx, { orgId, partId, optionNames: ["Size", "Colour"], self: null, add: [], ...params }));
const refusal = async (run: Promise<unknown>) => {
  try {
    await run;
    return null;
  } catch (error) {
    if (error instanceof VariantRefused) return error.message;
    throw error;
  }
};

test("choices are split, tidied and combined in order", () => {
  expect(parseOptionValues(" S, m ,M,, L ")).toEqual(["S", "m", "L"]);
  expect(variantCombinations([["S", "M"], ["Blue", "Red"]])).toEqual([["S", "Blue"], ["S", "Red"], ["M", "Blue"], ["M", "Red"]]);
  expect(variantCombinations([["S"], []])).toEqual([]);
  expect(usedOptionValues(["S / Blue", "M / Blue"], 2)).toEqual([["S", "M"], ["Blue"]]);
});

test("the item becomes one of them; the others copy its prices, not its stock or barcode", async () => {
  const id = await shirt();
  const { groupId, created } = await add(id, { self: ["M", "Blue"], add: [["S", "Blue"], ["M", "Blue"], ["L", "Blue"], ["l", "blue"]] });
  expect(created).toHaveLength(2);
  const rows = await loadVariants(db, orgId, groupId);
  expect(rows.map((r) => [r.name, r.variantLabel, r.qtyOnHand])).toEqual([
    ["T-shirt, M, Blue", "M / Blue", 7],
    ["T-shirt, S, Blue", "S / Blue", 0],
    ["T-shirt, L, Blue", "L / Blue", 0],
  ]);
  const copy = await db.part.findUniqueOrThrow({ where: { id: created[0] } });
  expect(copy).toMatchObject({ sellingPrice: 20_000, unitCost: 9_000, wholesalePrice: 15_000, wholesaleMinQty: 12, category: "Clothes", taxable: false, barcode: null });
  expect(new Set(rows.map((r) => r.sku)).size).toBe(3);
});

test("more can be added later from any of them, and none twice", async () => {
  const id = await shirt();
  const first = await add(id, { optionNames: ["Size"], self: ["S"], add: [["M"]] });
  const more = await add(first.created[0], { optionNames: ["Ignored"], add: [["S"], ["M"], ["XL"]] });
  expect(more).toMatchObject({ groupId: first.groupId });
  expect(more.created).toHaveLength(1);
  expect(await refusal(add(id, { add: [["XL"]] }))).toBe("Tick at least one to add.");
  expect((await loadVariants(db, orgId, first.groupId)).map((r) => r.name)).toEqual(["T-shirt, S", "T-shirt, M", "T-shirt, XL"]);
});

test("a refusal leaves the item as it was, and another business's item is not found", async () => {
  const id = await shirt();
  expect(await refusal(add(id, { self: null, add: [["S", "Red"]] }))).toBe("Choose which one this item is.");
  expect(await refusal(add(id, { self: ["S", "Red"], add: [] }))).toBe("Tick at least one to add.");
  expect(await db.part.findUniqueOrThrow({ where: { id }, select: { name: true, groupId: true } })).toEqual({ name: "T-shirt", groupId: null });
  expect(await refusal(add(id, { orgId: otherOrg, self: ["S", "Red"], add: [["M", "Red"]] }))).toBe("Item not found.");
});
