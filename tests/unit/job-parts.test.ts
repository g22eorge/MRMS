/**
 * Issue #19: one way to use parts on a job. A reservation is held at a
 * location, a fitted part leaves stock from that location, and a job that
 * finishes releases what it still holds.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";

import { consumeJobPart, JobPartRefused, releaseHeldPartsForFinishedJob, releaseJobPart, reservePartForJob } from "@/lib/inventory/job-parts";
import { moveStock, StockRefused } from "@/lib/inventory/stock";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let jobId: string;
let main: string;
let branch: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "job-parts")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  jobId = job.id;
  main = (await db.stockLocation.create({ data: { orgId, name: "Main", isDefault: true } })).id;
  branch = (await db.stockLocation.create({ data: { orgId, name: "Branch" } })).id;
});
afterAll(teardownTestDb);

async function part(at: Record<string, number>) {
  const p = await db.part.create({ data: { orgId, sku: `JP-${Date.now()}-${n++}`, name: "Job part" } });
  for (const [locationId, qty] of Object.entries(at)) {
    await db.$transaction((tx) => moveStock(tx, { orgId, partId: p.id, change: qty, locationId, userId }));
  }
  return p.id;
}
async function state(partId: string) {
  const p = await db.part.findUniqueOrThrow({ where: { id: partId }, select: { qtyOnHand: true, qtyReserved: true } });
  const rows = await db.partLocationStock.findMany({ where: { partId }, select: { locationId: true, qtyOnHand: true, qtyReserved: true } });
  return {
    onHand: p.qtyOnHand,
    reserved: p.qtyReserved,
    at: Object.fromEntries(rows.map((r) => [r.locationId === main ? "main" : "branch", [r.qtyOnHand, r.qtyReserved]])),
  };
}
const refusal = async (run: Promise<unknown>) => {
  try {
    await run;
    return null;
  } catch (error) {
    if (error instanceof JobPartRefused || error instanceof StockRefused) return error.code;
    throw error;
  }
};
const reserve = (partId: string, quantity: number, locationId?: string) =>
  reservePartForJob({ orgId, userId, jobId, partId, quantity, locationId });

test("reserving holds the part at the default location and leaves stock on hand", async () => {
  const id = await part({ [main]: 5 });
  const reservationId = await reserve(id, 2);

  expect(await state(id)).toEqual({ onHand: 5, reserved: 2, at: { main: [5, 2] } });
  expect((await db.partReservation.findUniqueOrThrow({ where: { id: reservationId }, select: { locationId: true } })).locationId).toBe(main);
});

test("holds compete with each other, not with stock elsewhere", async () => {
  const id = await part({ [main]: 2, [branch]: 5 });
  await reserve(id, 2);
  expect(await refusal(reserve(id, 1))).toBe("INSUFFICIENT_STOCK");
  await reserve(id, 1, branch);
  expect(await state(id)).toEqual({ onHand: 7, reserved: 3, at: { main: [2, 2], branch: [5, 1] } });
});

test("a fitted part leaves stock from the location it was held at", async () => {
  const id = await part({ [main]: 1, [branch]: 4 });
  const reservationId = await reserve(id, 2, branch);
  await consumeJobPart({ orgId, userId, reservationId });

  expect(await state(id)).toEqual({ onHand: 3, reserved: 0, at: { main: [1, 0], branch: [2, 0] } });
  const ledger = await db.partStockTransaction.findFirst({ where: { partId: id, jobId }, select: { type: true, quantity: true, locationId: true, reason: true } });
  expect([ledger?.type, ledger?.quantity, ledger?.locationId, ledger?.reason]).toEqual(["OUT", 2, branch, "REPAIR_CONSUME"]);
  expect(await refusal(consumeJobPart({ orgId, userId, reservationId }))).toBe("ALREADY_CONSUMED");
});

test("a returned part ends the hold and leaves stock alone", async () => {
  const id = await part({ [main]: 3 });
  const reservationId = await reserve(id, 2);
  await releaseJobPart({ orgId, reservationId });

  expect(await state(id)).toEqual({ onHand: 3, reserved: 0, at: { main: [3, 0] } });
  expect(await refusal(releaseJobPart({ orgId, reservationId }))).toBe("ALREADY_RELEASED");
});

test("fitting a part whose stock was sold in the meantime is refused and the hold stays", async () => {
  const id = await part({ [main]: 2 });
  const reservationId = await reserve(id, 2);
  // A sale may take held stock.
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: id, change: -1, userId }));

  expect(await refusal(consumeJobPart({ orgId, userId, reservationId }))).toBe("INSUFFICIENT_STOCK");
  expect(await state(id)).toEqual({ onHand: 1, reserved: 2, at: { main: [1, 2] } });
  expect((await db.partReservation.findUniqueOrThrow({ where: { id: reservationId }, select: { status: true } })).status).toBe("RESERVED");
});

test("another organisation cannot touch a reservation", async () => {
  const id = await part({ [main]: 2 });
  const reservationId = await reserve(id, 1);
  const other = (await createOrg(db, "job-parts-other")).id;

  expect(await refusal(consumeJobPart({ orgId: other, userId, reservationId }))).toBe("RESERVATION_NOT_FOUND");
  expect(await refusal(releaseJobPart({ orgId: other, reservationId }))).toBe("RESERVATION_NOT_FOUND");
  expect(await refusal(reservePartForJob({ orgId: other, userId, jobId, partId: id, quantity: 1 }))).toBe("JOB_NOT_FOUND");
});

test("a finished job releases the parts it still holds; an open one keeps them", async () => {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("no job");
  const id = await part({ [main]: 4 });
  const fitted = await reservePartForJob({ orgId, userId, jobId: job.id, partId: id, quantity: 1 });
  await reservePartForJob({ orgId, userId, jobId: job.id, partId: id, quantity: 2 });
  await consumeJobPart({ orgId, userId, reservationId: fitted });

  expect(await releaseHeldPartsForFinishedJob(orgId, job.id, "IN_REPAIR")).toBe(0);
  expect((await state(id)).reserved).toBe(2);
  expect(await releaseHeldPartsForFinishedJob(orgId, job.id, "COMPLETED")).toBe(1);
  expect(await state(id)).toEqual({ onHand: 3, reserved: 0, at: { main: [3, 0] } });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
const writes = (model: string) => new RegExp(`${model}\\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\\(`);
function writers(test: (src: string) => boolean): string[] {
  return [...files("app"), ...files("lib")].filter((file) => test(readFileSync(file, "utf8"))).sort();
}

test("only the stock module writes stock on hand and the stock ledger", () => {
  expect(writers((src) => writes("partStockTransaction").test(src))).toEqual(["lib/inventory/stock.ts"]);
  expect(writers((src) => /qtyOnHand:\s*\{\s*(increment|decrement)/.test(src))).toEqual(["lib/inventory/stock.ts"]);
  expect(writers((src) => writes("partLocationStock").test(src))).toEqual(["lib/inventory/job-parts.ts", "lib/inventory/stock.ts"]);
});

test("only the job parts module writes reservations and reserved counts", () => {
  expect(writers((src) => writes("partReservation").test(src))).toEqual(["lib/inventory/job-parts.ts"]);
  expect(writers((src) => /qtyReserved:\s*\{\s*(increment|decrement)/.test(src))).toEqual(["lib/inventory/job-parts.ts"]);
});
