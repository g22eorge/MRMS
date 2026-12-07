/**
 * A dispatched transfer that never arrived comes back to its source location.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { moveStock } from "@/lib/inventory/stock";
import { returnDispatchedTransfer } from "@/lib/inventory/transfer-return";
import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let source: string;
let destination: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "transfer-return")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  source = (await db.stockLocation.create({ data: { orgId, name: "Main", isDefault: true } })).id;
  destination = (await db.stockLocation.create({ data: { orgId, name: "Branch" } })).id;
});
afterAll(teardownTestDb);

/** A part with 10 at the source and a transfer of 4, dispatched (so 4 are in transit). */
async function dispatched() {
  const part = await db.part.create({ data: { orgId, sku: `TR-${Date.now()}-${n++}`, name: "Transfer part" } });
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: part.id, change: 10, locationId: source, userId }));
  const transfer = await db.stockTransfer.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), transferNumber: `TRF-${Date.now()}-${n++}`, status: "DISPATCHED", fromLocationId: source, toLocationId: destination,
      createdById: userId, dispatchedAt: new Date(),
      items: { create: [{ partId: part.id, quantity: 4, qtyDispatched: 4 }] },
    } as never,
  });
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: part.id, change: -4, locationId: source, userId }));
  return { partId: part.id, transferId: transfer.id };
}
async function stock(partId: string) {
  const part = await db.part.findUniqueOrThrow({ where: { id: partId }, select: { qtyOnHand: true } });
  const rows = await db.partLocationStock.findMany({ where: { partId }, select: { locationId: true, qtyOnHand: true } });
  const at = (id: string) => rows.find((row) => row.locationId === id)?.qtyOnHand ?? 0;
  return { total: part.qtyOnHand, source: at(source), destination: at(destination) };
}

test("the dispatched quantity goes back to the source and the transfer is closed", async () => {
  const { partId, transferId } = await dispatched();
  expect(await stock(partId)).toEqual({ total: 6, source: 6, destination: 0 });

  expect(await returnDispatchedTransfer({ orgId, transferId, userId })).toMatch(/^TRF-/);
  expect(await stock(partId)).toEqual({ total: 10, source: 10, destination: 0 });
  expect((await db.stockTransfer.findUniqueOrThrow({ where: { id: transferId }, select: { status: true } })).status).toBe("CANCELLED");
});

test("it can only be returned once, and not after it has been received", async () => {
  const first = await dispatched();
  await returnDispatchedTransfer({ orgId, transferId: first.transferId, userId });
  expect(await returnDispatchedTransfer({ orgId, transferId: first.transferId, userId })).toBeNull();
  expect((await stock(first.partId)).total).toBe(10);

  const second = await dispatched();
  await db.stockTransfer.update({ where: { id: second.transferId }, data: { status: "RECEIVED" } });
  expect(await returnDispatchedTransfer({ orgId, transferId: second.transferId, userId })).toBeNull();
  expect((await stock(second.partId)).total).toBe(6);
});

test("another organisation cannot return it", async () => {
  const { partId, transferId } = await dispatched();
  const other = (await createOrg(db, "transfer-return-other")).id;
  expect(await returnDispatchedTransfer({ orgId: other, transferId, userId })).toBeNull();
  expect((await stock(partId)).total).toBe(6);
});
