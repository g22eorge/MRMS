/**
 * ADR-007 rule 1: staff alerts reach active ADMIN, MANAGER and OPS users,
 * each filtered by their own notification preference. This was written four
 * ways before; alertStaff and alertUsers are now the only writers of
 * Notification rows.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { alertStaff, alertUsers } from "@/lib/notifications/staff-alerts";
import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "staff-alerts")).id;
  for (const role of ["ADMIN", "MANAGER", "OPS", "TECHNICIAN_INTERNAL", "FRONT_DESK"]) {
    ids[role] = (await createUser(db, orgId, { role })).id;
  }
  ids.INACTIVE_ADMIN = (await createUser(db, orgId, { role: "ADMIN", isActive: false })).id;
  // OPS has turned payment alerts off; nobody else has saved preferences.
  await db.notificationPreferences.create({ data: { userId: ids.OPS, notifyPaymentReceived: false } });
});
afterAll(teardownTestDb);

async function recipients(title: string) {
  const rows = await db.notification.findMany({ where: { orgId, title }, select: { userId: true, orgId: true } });
  return new Set(rows.map((r) => r.userId));
}

test("an alert reaches active ADMIN, MANAGER and OPS users only", async () => {
  const count = await alertStaff(orgId, { type: "STATUS_CHANGE", title: "t-roles", message: "m" }, { preference: "notifyStatusChange" });

  const got = await recipients("t-roles");
  expect(count).toBe(3);
  expect(got).toEqual(new Set([ids.ADMIN, ids.MANAGER, ids.OPS]));
});

test("a user who turned the preference off is skipped", async () => {
  await alertStaff(orgId, { type: "PAYMENT_RECEIVED", title: "t-pref", message: "m" }, { preference: "notifyPaymentReceived" });

  const got = await recipients("t-pref");
  expect(got.has(ids.OPS)).toBe(false);
  expect(got.has(ids.ADMIN)).toBe(true);
  expect(got.has(ids.MANAGER)).toBe(true);
});

test("without a preference every alert user gets it", async () => {
  await alertStaff(orgId, { type: "BILLING", title: "t-nopref", message: "m" });
  expect(await recipients("t-nopref")).toEqual(new Set([ids.ADMIN, ids.MANAGER, ids.OPS]));
});

test("alertUsers writes to exactly the users named, under the org", async () => {
  const count = await alertUsers(orgId, [ids.TECHNICIAN_INTERNAL], { type: "JOB_ASSIGNED", title: "t-named", message: "m" });

  expect(count).toBe(1);
  // Scoped to this run's user: the scratch database keeps earlier runs' rows.
  const rows = await db.notification.findMany({ where: { title: "t-named", userId: ids.TECHNICIAN_INTERNAL }, select: { userId: true, orgId: true } });
  expect(rows).toEqual([{ userId: ids.TECHNICIAN_INTERNAL, orgId }]);
});

test("an alert for nobody writes nothing", async () => {
  expect(await alertUsers(orgId, [], { type: "JOB_ASSIGNED", title: "t-empty", message: "m" })).toBe(0);
});
