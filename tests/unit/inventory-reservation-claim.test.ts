import { describe, it, expect, mock } from "bun:test";

/**
 * Consuming or releasing a reservation claims it with a conditional update.
 * Two clicks that both read RESERVED must not both decrement stock: the second
 * finds nothing left to claim and throws before touching any balance.
 */

const calls: string[] = [];
let claimCount = 1;

const tx = {
  partReservation: {
    findUnique: async () => ({ id: "r1", partId: "p1", quantity: 2, status: "RESERVED", jobId: null }),
    updateMany: async (args: { where: { status?: string } }) => {
      calls.push(`claim:${args.where.status}`);
      return { count: claimCount };
    },
    update: async () => {
      calls.push("unconditional-update");
      return {};
    },
  },
  partLocationStock: { upsert: async () => { calls.push("location"); return {}; } },
  partStockTransaction: { create: async () => { calls.push("ledger"); return {}; } },
  part: { update: async () => { calls.push("part"); return {}; } },
};

mock.module("@/lib/prisma", () => ({
  prisma: { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) },
}));

const { consumeReservation, releaseReservation, InventoryError } = await import("@/lib/inventory-service");
const ctx = { orgId: "o1", performedById: "u1" };

describe("reservation claim", () => {
  it("consume claims only a RESERVED row, then moves stock", async () => {
    calls.length = 0;
    claimCount = 1;
    await consumeReservation({ reservationId: "r1", locationId: "l1", ctx });
    expect(calls[0]).toBe("claim:RESERVED");
    expect(calls).toContain("part");
    expect(calls).not.toContain("unconditional-update");
  });

  it("consume that loses the race throws and moves no stock", async () => {
    calls.length = 0;
    claimCount = 0;
    await expect(consumeReservation({ reservationId: "r1", locationId: "l1", ctx })).rejects.toBeInstanceOf(InventoryError);
    expect(calls).toEqual(["claim:RESERVED"]);
  });

  it("release that loses the race throws and moves no stock", async () => {
    calls.length = 0;
    claimCount = 0;
    await expect(releaseReservation({ reservationId: "r1", locationId: "l1", ctx })).rejects.toBeInstanceOf(InventoryError);
    expect(calls).toEqual(["claim:RESERVED"]);
  });
});
