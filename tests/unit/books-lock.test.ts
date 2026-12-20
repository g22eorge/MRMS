/**
 * Closed books (owner, 2026-12-20): nothing posts, reverses or voids on or
 * before the day the business closed its books up to.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { BooksClosedError } from "@/lib/accounting/period-lock";
import { postJournalEntry, reverseJournalEntry } from "@/lib/accounting/post";

import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";

const closedDay = new Date("2026-11-30T12:00:00+03:00");
const openDay = new Date("2026-12-02T12:00:00+03:00");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `books-lock-${Math.random().toString(36).slice(2, 8)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const post = (reference: string, date: Date) =>
  db.$transaction((tx) =>
    postJournalEntry(tx, {
      orgId,
      userId,
      date,
      reference,
      description: "Test",
      lines: [
        { code: "1010", debit: 1_000 },
        { code: "4000", credit: 1_000 },
      ],
    }),
  );

test("with nothing closed, any date posts", async () => {
  expect(await post("lock:a", closedDay)).not.toBeNull();
});

test("a closed month refuses a new entry and a reversal dated in it, and takes later ones", async () => {
  await db.organization.update({ where: { id: orgId }, data: { booksLockedThrough: new Date("2026-11-30T23:59:59.999+03:00") } });

  await expect(post("lock:b", closedDay)).rejects.toBeInstanceOf(BooksClosedError);
  expect(await db.journalEntry.count({ where: { orgId, reference: "lock:b" } })).toBe(0);

  await expect(
    db.$transaction((tx) => reverseJournalEntry(tx, { orgId, userId, originalReference: "lock:a", date: closedDay })),
  ).rejects.toBeInstanceOf(BooksClosedError);

  // Corrections land in the open month instead.
  expect(await post("lock:c", openDay)).not.toBeNull();
  expect(await db.$transaction((tx) => reverseJournalEntry(tx, { orgId, userId, originalReference: "lock:a", date: openDay }))).not.toBeNull();
});

test("reopening the books lets the date post again", async () => {
  await db.organization.update({ where: { id: orgId }, data: { booksLockedThrough: null } });
  expect(await post("lock:d", closedDay)).not.toBeNull();
});
