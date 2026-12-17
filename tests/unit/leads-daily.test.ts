/**
 * The daily leads pass against the database: who is reminded, and which
 * leads go stale.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mainBranch } from "./helpers";

const { runLeadsForOrg } = await import("@/lib/leads/daily");
const { setupTestDb, teardownTestDb, createOrg, createUser } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
// The real clock: a reminder is stamped by the database when it is written.
const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000);

beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(async () => {
  await teardownTestDb();
});

async function org() {
  const created = await createOrg(db, `leads-daily-${Date.now()}`);
  const owner = await createUser(db, created.id, { role: "SALES" });
  return { orgId: created.id, ownerId: owner.id };
}

/** updatedAt is set by the database, so an old lead has to be back-dated. */
async function lead(orgId: string, data: { name: string; ownerId?: string; touchedDaysAgo?: number; followUpAt?: Date | null; status?: "NEW" | "WON" }) {
  const created = await db.lead.create({
    data: { orgId, branchId: await mainBranch(db, orgId), fullName: data.name, phone: "0700000000", assignedToId: data.ownerId ?? null, followUpAt: data.followUpAt ?? null, status: data.status ?? "NEW" },
  });
  if (data.touchedDaysAgo != null) {
    await db.$executeRaw`UPDATE "Lead" SET "updatedAt" = ${daysAgo(data.touchedDaysAgo)}, "createdAt" = ${daysAgo(data.touchedDaysAgo)} WHERE "id" = ${created.id}`;
  }
  return created.id;
}
const statusOf = async (id: string) => (await db.lead.findUniqueOrThrow({ where: { id } })).status;

test("an open lead nobody has touched for 30 days goes stale, with a line in its history", async () => {
  const { orgId, ownerId } = await org();
  const quiet = await lead(orgId, { name: "Quiet", ownerId, touchedDaysAgo: 31 });
  const recent = await lead(orgId, { name: "Recent", ownerId, touchedDaysAgo: 29 });
  const won = await lead(orgId, { name: "Won", ownerId, touchedDaysAgo: 90, status: "WON" });

  const outcome = await runLeadsForOrg(orgId, now);

  expect(outcome.stale).toBe(1);
  expect(await statusOf(quiet)).toBe("STALE");
  expect(await statusOf(recent)).toBe("NEW");
  expect(await statusOf(won)).toBe("WON");
  const history = await db.leadActivity.findMany({ where: { leadId: quiet } });
  expect(history.map((h) => h.note)).toEqual(["Marked stale automatically: nothing recorded for 30 days"]);
});

test("a quiet lead is kept open by a recent note or a follow-up still ahead", async () => {
  const { orgId, ownerId } = await org();
  const noted = await lead(orgId, { name: "Noted", ownerId, touchedDaysAgo: 60 });
  await db.leadActivity.create({ data: { leadId: noted, userId: ownerId, type: "CALL", note: "Rang", createdAt: daysAgo(2) } });
  const waiting = await lead(orgId, { name: "Waiting", ownerId, followUpAt: new Date(now.getTime() + 5 * 86400000) });
  await db.$executeRaw`UPDATE "Lead" SET "updatedAt" = ${daysAgo(60)} WHERE "id" = ${waiting}`;

  expect((await runLeadsForOrg(orgId, now)).stale).toBe(0);
  expect(await statusOf(noted)).toBe("NEW");
  expect(await statusOf(waiting)).toBe("NEW");
});

test("the owner is reminded once a day of the leads due, and not of anyone else's", async () => {
  const { orgId, ownerId } = await org();
  const colleague = await createUser(db, orgId, { role: "SALES" });
  await lead(orgId, { name: "Amina", ownerId, followUpAt: daysAgo(1) });
  await lead(orgId, { name: "Brian", ownerId, followUpAt: now });
  await lead(orgId, { name: "Later", ownerId, followUpAt: new Date(now.getTime() + 3 * 86400000) });
  await lead(orgId, { name: "Closed", ownerId, followUpAt: daysAgo(1), status: "WON" });

  expect((await runLeadsForOrg(orgId, now)).reminded).toBe(1);
  expect((await runLeadsForOrg(orgId, now)).reminded).toBe(0);

  const notes = await db.notification.findMany({ where: { orgId, type: "LEAD_FOLLOW_UP" } });
  expect(notes).toHaveLength(1);
  expect(notes[0].userId).toBe(ownerId);
  expect(notes[0].message).toBe("2 leads are due a follow-up: Amina, Brian.");
  expect(await db.notification.count({ where: { userId: colleague.id } })).toBe(0);
});

// A lead whose owner has left goes to the administrators too (AN4).
test("a lead nobody owns, or whose owner left, is put to the administrators", async () => {
  const { orgId } = await org();
  const admin = await createUser(db, orgId, { role: "ADMIN" });
  const gone = await createUser(db, orgId, { role: "SALES", isActive: false });
  await lead(orgId, { name: "Orphan", followUpAt: daysAgo(1) });
  await lead(orgId, { name: "Theirs", ownerId: gone.id, followUpAt: daysAgo(1) });

  await runLeadsForOrg(orgId, now);

  const notes = await db.notification.findMany({ where: { orgId, type: "LEAD_FOLLOW_UP" } });
  expect(notes.map((n) => [n.userId, n.message])).toEqual([[admin.id, "2 leads are due a follow-up: Orphan, Theirs."]]);
});
