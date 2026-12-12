import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { can } from "@/lib/permissions";
import { STALE_DAYS, partUses, staleCutoff, whyNotDeletable } from "@/lib/inventory/retire";

// A stand-in database: each record kind answers with the count given for it.
function fakeDb(counts: Record<string, number> = {}) {
  const model = (name: string) => ({ count: async () => counts[name] ?? 0 });
  return new Proxy({}, { get: (_t, name: string) => model(name) }) as never;
}

const part = { id: "p1", qtyOnHand: 0, qtyReserved: 0 };

describe("items no longer stocked", () => {
  test("an item never used anywhere, with no stock, can be deleted", async () => {
    expect(await whyNotDeletable(fakeDb(), part)).toBeNull();
  });

  test("an item with stock on hand or kept for a job cannot", async () => {
    expect(await whyNotDeletable(fakeDb(), { ...part, qtyOnHand: 2 })).toBe("it still has stock");
    expect(await whyNotDeletable(fakeDb(), { ...part, qtyReserved: 1 })).toBe("it still has stock");
  });

  test("an item a location still holds cannot", async () => {
    expect(await whyNotDeletable(fakeDb({ partLocationStock: 1 }), part)).toBe("a location still holds some");
  });

  test("an item on any record cannot, and the reason names the records", async () => {
    expect(await whyNotDeletable(fakeDb({ saleItem: 3, stockCountItem: 1 }), part)).toBe("it is on sales, stock counts");
    for (const kind of [
      "partStockTransaction", "saleItem", "partReservation", "quotationItem", "purchaseOrderItem",
      "purchaseRequestItem", "goodsReceivedItem", "creditNoteItem", "deliveryNoteItem", "stockTransferItem", "stockCountItem",
    ]) {
      expect(await partUses(fakeDb({ [kind]: 1 }), "p1")).toHaveLength(1);
    }
  });

  test("not stocked lately means quiet for 90 days", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    expect(STALE_DAYS).toBe(90);
    expect(staleCutoff(now).toISOString()).toBe("2026-09-13T12:00:00.000Z");
  });

  test("only an administrator switches many items at once or deletes", () => {
    expect(can.retireInventory({ role: "ADMIN" } as never)).toBe(true);
    for (const role of ["MANAGER", "OPS", "TECH_MANAGER", "FINANCE", "SALES"]) {
      expect(can.retireInventory({ role } as never)).toBe(false);
    }
  });

  test("the bulk actions check the right and re-check each delete inside its transaction", () => {
    const actions = readFileSync("app/(app)/inventory/actions.ts", "utf8");
    const bulk = actions.slice(actions.indexOf("async function requireRetireRights"));
    expect(bulk).toContain("can.retireInventory(user)");
    const del = actions.slice(actions.indexOf("export async function deletePartsAction"));
    expect(del).toContain("prisma.$transaction(async (tx)");
    expect(del.indexOf("whyNotDeletable(tx, fresh)")).toBeLessThan(del.indexOf("tx.part.deleteMany"));
    expect(del).toContain("where: { id: part.id, orgId }");
    expect(del).toContain('action: "PART_DELETED"');
  });
});
