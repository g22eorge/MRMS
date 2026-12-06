/**
 * One target per business, owner, kind of period, period and measure: so a
 * person can hold more than one month, and more than one measure in a month.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { saveTarget } from "@/lib/targets/save-target";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let otherOrgId = "";
let userId = "";
let adminId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "targets-unique")).id;
  otherOrgId = (await createOrg(db, "targets-unique-other")).id;
  adminId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const monthly = (periodLabel: string, metric: "REVENUE" | "JOBS_COMPLETED", targetValue: number, owner: { userId?: string; org?: string } = { userId }) =>
  saveTarget({
    orgId: owner.org ?? orgId,
    entityType: owner.userId ? "USER" : "COMPANY",
    userId: owner.userId ?? null,
    metric,
    period: "MONTHLY",
    periodLabel,
    targetValue,
    setById: adminId,
  }, db as never);

const targetsOf = (where: Record<string, unknown>) =>
  db.salesTarget.findMany({ where: { orgId, ...where }, orderBy: [{ periodLabel: "asc" }, { metric: "asc" }], select: { periodLabel: true, metric: true, targetValue: true } });

test("one person holds November and December, and two measures in the same month", async () => {
  expect((await monthly("2026-11", "REVENUE", 1000)).created).toBe(true);
  expect((await monthly("2026-12", "REVENUE", 2000)).created).toBe(true);
  expect((await monthly("2026-12", "JOBS_COMPLETED", 30)).created).toBe(true);
  expect(await targetsOf({ userId })).toEqual([
    { periodLabel: "2026-11", metric: "REVENUE", targetValue: 1000 },
    { periodLabel: "2026-12", metric: "REVENUE", targetValue: 2000 },
    { periodLabel: "2026-12", metric: "JOBS_COMPLETED", targetValue: 30 },
  ]);
});

test("saving the same target again changes it instead of adding another", async () => {
  const first = await monthly("2027-01", "REVENUE", 500);
  const again = await monthly("2027-01", "REVENUE", 750);
  expect(again).toEqual({ id: first.id, created: false });
  expect(await targetsOf({ userId, periodLabel: "2027-01" })).toEqual([{ periodLabel: "2027-01", metric: "REVENUE", targetValue: 750 }]);
});

test("a whole-business target is one per month and measure too, and businesses do not share", async () => {
  const first = await monthly("2026-12", "REVENUE", 9000, {});
  expect((await monthly("2026-12", "REVENUE", 9500, {})).id).toBe(first.id);
  expect(await db.salesTarget.count({ where: { orgId, userId: null, entityType: "COMPANY", periodLabel: "2026-12", metric: "REVENUE" } })).toBe(1);
  expect((await monthly("2026-12", "REVENUE", 100, { org: otherOrgId })).created).toBe(true);
});

test("the database refuses a second copy, even of a target with no person, team or branch", async () => {
  const company = { orgId, entityType: "COMPANY" as const, metric: "REVENUE" as const, period: "MONTHLY", periodLabel: "2027-03", targetValue: 1 };
  await db.salesTarget.create({ data: company });
  await expect(Promise.resolve(db.salesTarget.create({ data: company }))).rejects.toMatchObject({ code: "P2002" });

  const person = { ...company, entityType: "USER" as const, userId };
  await db.salesTarget.create({ data: person });
  await expect(Promise.resolve(db.salesTarget.create({ data: person }))).rejects.toMatchObject({ code: "P2002" });
});

test("two saves of the same new target at once leave one target", async () => {
  const results = await Promise.all([monthly("2027-06", "REVENUE", 10), monthly("2027-06", "REVENUE", 20)]);
  expect(new Set(results.map((r) => r.id)).size).toBe(1);
  expect(await db.salesTarget.count({ where: { orgId, userId, periodLabel: "2027-06", metric: "REVENUE" } })).toBe(1);
});

test("targets whose person was removed do not block each other", async () => {
  // Removing a person empties userId on their targets (ON DELETE SET NULL).
  // Two such leftovers for the same month must not clash.
  const leftover = { orgId, entityType: "USER" as const, userId: null, metric: "REVENUE" as const, period: "MONTHLY", periodLabel: "2027-09", targetValue: 1 };
  await db.salesTarget.create({ data: leftover });
  await db.salesTarget.create({ data: leftover });
  expect(await db.salesTarget.count({ where: { orgId, entityType: "USER", userId: null, periodLabel: "2027-09" } })).toBe(2);
});
