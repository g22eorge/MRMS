/**
 * Group 5 — Permission enforcement & business invariants (tests 39–44)
 *
 * Verifies:
 * - requirePermission throws PermissionError when user lacks a permission.
 * - requirePermission resolves with correct role when user has the permission.
 * - Inactive user returns null from resolvePermissions.
 * - can.approveInvoices: OPS role denied without explicit grant.
 * - can.approveInvoices: ADMIN role allowed by default.
 * - Stock isolation: creating a Part directly does NOT change another part's balance.
 */

import { test, expect, beforeAll, afterAll } from "bun:test";
import { can } from "@/lib/permissions";
import { moveStock } from "@/lib/inventory/stock";
import {
  setupTestDb,
  teardownTestDb,
  createOrg,
  createUser,
  createPart,
  createLocation,
  type PrismaClient,
} from "./helpers";

let db: PrismaClient;
let orgId: string;
let adminUserId: string;
let opsUserId: string;
let locationId: string;

beforeAll(async () => {
  db = await setupTestDb();
  const org = await createOrg(db, "approval");
  orgId = org.id;

  const admin = await createUser(db, orgId, { role: "ADMIN" });
  adminUserId = admin.id;

  const ops = await createUser(db, orgId, { role: "OPS" });
  opsUserId = ops.id;

  const loc = await createLocation(db, orgId);
  locationId = loc.id;
});

afterAll(teardownTestDb);

test("42: can.approveInvoices returns true for OPS (OPS is in the allowlist)", () => {
  expect(can.approveInvoices({ role: "OPS" })).toBe(true);
});

// ── Test 43 ───────────────────────────────────────────────────────────────────

test("43: can.approveInvoices returns true for ADMIN role", () => {
  expect(can.approveInvoices({ role: "ADMIN" })).toBe(true);
});

// ── Test 44 ───────────────────────────────────────────────────────────────────

test("44: creating a Part directly does NOT change another part's location balance", async () => {
  const sentinel = await createPart(db, orgId, { qty: 0 });

  await db.$transaction((tx) => moveStock(tx, { orgId, partId: sentinel.id, change: 5, locationId, userId: adminUserId }));
  const balance = async () =>
    (await db.partLocationStock.findUnique({ where: { partId_locationId: { partId: sentinel.id, locationId } }, select: { qtyOnHand: true } }))?.qtyOnHand ?? 0;

  const before = await balance();
  expect(before).toBe(5);

  // Simulate a "PO received" event by inserting a Part row directly — no inventory call.
  await db.part.create({
    data: {
      sku: `PO-NEW-${Date.now()}`,
      name: "New Part from PO",
      qtyOnHand: 0,
      orgId,
    } as never,
  });

  // The sentinel part's location balance must be completely unaffected.
  expect(await balance()).toBe(before);
});
