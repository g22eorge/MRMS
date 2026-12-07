/**
 * The journal list shows the newest day first and, within a day, the entry
 * made last first. Entries the system writes carry a time of day while dated
 * entries sit at midnight, so ordering by the stored timestamp put a morning
 * payment above an expense recorded after it on the same day.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { journalPageIds } from "@/lib/accounting/journal-list-order";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let otherOrgId = "";
let userId = "";
let otherUserId = "";
const TZ = "Africa/Kampala";

// Kampala is UTC+3: 09:36Z is 12:36 there, 21:00Z the previous evening is midnight.
const at = (iso: string) => new Date(iso);

async function entry(org: string, user: string, number: string, date: string, createdAt: string, extra: Record<string, unknown> = {}) {
  return db.journalEntry.create({
    data: {
      orgId: org,
      createdById: user,
      entryNumber: number,
      date: at(date),
      createdAt: at(createdAt),
      description: `Entry ${number}`,
      status: "POSTED",
      ...extra,
    },
    select: { id: true },
  });
}

let payment = "";
let expenseA = "";
let expenseB = "";
let backdated = "";
let draft = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "journal-list-order")).id;
  otherOrgId = (await createOrg(db, "journal-list-order-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  otherUserId = (await createUser(db, otherOrgId, { role: "ADMIN" })).id;

  // 7 Dec, Kampala time. The payment was made first, at 12:36.
  payment = (await entry(orgId, userId, "JE-1", "2026-12-07T09:36:00Z", "2026-12-07T09:36:00Z")).id;
  // Two expenses dated 7 Dec (midnight Kampala), recorded after the payment.
  expenseA = (await entry(orgId, userId, "JE-2", "2026-12-06T21:00:00Z", "2026-12-07T09:40:00Z")).id;
  expenseB = (await entry(orgId, userId, "JE-3", "2026-12-06T21:00:00Z", "2026-12-07T09:45:00Z")).id;
  // Recorded last of all, but dated 4 Dec: it belongs below everything of 7 Dec.
  backdated = (await entry(orgId, userId, "JE-4", "2026-12-03T21:00:00Z", "2026-12-07T10:00:00Z", { description: "Rent for the shop" })).id;
  draft = (await entry(orgId, userId, "JE-5", "2026-12-01T09:00:00Z", "2026-12-01T09:00:00Z", { status: "DRAFT" })).id;
  // Another business's entry on the same day never appears.
  await entry(otherOrgId, otherUserId, "JE-1", "2026-12-07T10:30:00Z", "2026-12-07T10:30:00Z");
});

afterAll(async () => {
  for (const id of [orgId, otherOrgId]) if (id) await db.journalEntry.deleteMany({ where: { orgId: id } });
  for (const id of [orgId, otherOrgId]) if (id) await db.branch.deleteMany({ where: { orgId: id } });
  await db.user.deleteMany({ where: { id: { in: [userId, otherUserId].filter(Boolean) } } });
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId].filter(Boolean) } } });
  await teardownTestDb();
});

const december = { from: at("2026-11-30T21:00:00Z"), to: at("2026-12-31T20:59:59Z") };

test("within a day the entry made last comes first, whatever time of day it is dated", async () => {
  const ids = await journalPageIds(db, { orgId, ...december }, { skip: 0, take: 10 }, TZ);
  expect(ids).toEqual([expenseB, expenseA, payment, backdated, draft]);
});

test("pages follow the same order", async () => {
  const first = await journalPageIds(db, { orgId, ...december }, { skip: 0, take: 2 }, TZ);
  const second = await journalPageIds(db, { orgId, ...december }, { skip: 2, take: 2 }, TZ);
  expect(first).toEqual([expenseB, expenseA]);
  expect(second).toEqual([payment, backdated]);
});

test("the status, period and search filters narrow the list", async () => {
  expect(await journalPageIds(db, { orgId, ...december, status: "DRAFT" }, { skip: 0, take: 10 }, TZ)).toEqual([draft]);
  expect(
    await journalPageIds(db, { orgId, from: at("2026-12-06T21:00:00Z"), to: at("2026-12-07T20:59:59Z") }, { skip: 0, take: 10 }, TZ),
  ).toEqual([expenseB, expenseA, payment]);
  expect(await journalPageIds(db, { orgId, ...december, search: "rent FOR" }, { skip: 0, take: 10 }, TZ)).toEqual([backdated]);
  expect(await journalPageIds(db, { orgId, ...december, search: "JE-3" }, { skip: 0, take: 10 }, TZ)).toEqual([expenseB]);
});

test("search text is matched literally, not as a pattern", async () => {
  expect(await journalPageIds(db, { orgId, ...december, search: "%" }, { skip: 0, take: 10 }, TZ)).toEqual([]);
  expect(await journalPageIds(db, { orgId, ...december, search: "JE_3" }, { skip: 0, take: 10 }, TZ)).toEqual([]);
});
