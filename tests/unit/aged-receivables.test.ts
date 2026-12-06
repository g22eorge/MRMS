/**
 * The ageing rule behind Aged receivables (lib/finance/aged-receivables):
 * by due date, from the issue date when there is none, in whole calendar days
 * on the business's clock.
 */
import { describe, expect, test } from "bun:test";

import { ageBucket, ageReceivables, calendarDaysBetween, daysOverdue } from "@/lib/finance/aged-receivables";

const ZONE = "Africa/Kampala";
// Midday on 7 December 2026 in Kampala.
const TODAY = new Date("2026-12-07T09:00:00Z");
const day = (key: string) => new Date(`${key}T09:00:00Z`);

describe("ageBucket", () => {
  test("due today or later is not yet due", () => {
    expect(ageBucket({ dueDate: day("2026-12-07"), issuedAt: day("2026-10-01") }, TODAY, ZONE)).toBe("notDue");
    expect(ageBucket({ dueDate: day("2026-12-20"), issuedAt: day("2026-10-01") }, TODAY, ZONE)).toBe("notDue");
  });

  test("the edges of each band, by days past the due date", () => {
    const due = (daysAgo: number) => ({ dueDate: new Date(TODAY.getTime() - daysAgo * 86_400_000), issuedAt: day("2026-01-01") });
    expect(ageBucket(due(1), TODAY, ZONE)).toBe("d1to30");
    expect(ageBucket(due(30), TODAY, ZONE)).toBe("d1to30");
    expect(ageBucket(due(31), TODAY, ZONE)).toBe("d31to60");
    expect(ageBucket(due(60), TODAY, ZONE)).toBe("d31to60");
    expect(ageBucket(due(61), TODAY, ZONE)).toBe("d61to90");
    expect(ageBucket(due(90), TODAY, ZONE)).toBe("d61to90");
    expect(ageBucket(due(91), TODAY, ZONE)).toBe("over90");
    expect(ageBucket(due(400), TODAY, ZONE)).toBe("over90");
  });

  test("with no due date it ages from the day it was issued", () => {
    expect(ageBucket({ dueDate: null, issuedAt: day("2026-12-07") }, TODAY, ZONE)).toBe("notDue");
    expect(ageBucket({ issuedAt: day("2026-11-20") }, TODAY, ZONE)).toBe("d1to30");
    expect(ageBucket({ dueDate: null, issuedAt: day("2026-10-20") }, TODAY, ZONE)).toBe("d31to60");
    expect(daysOverdue({ dueDate: null, issuedAt: day("2026-11-07") }, TODAY, ZONE)).toBe(30);
  });

  test("the due date wins over the issue date", () => {
    expect(ageBucket({ dueDate: day("2026-12-31"), issuedAt: day("2026-01-01") }, TODAY, ZONE)).toBe("notDue");
  });

  test("days are calendar days on the business's clock, not 24-hour blocks", () => {
    // 22:30 UTC on the 6th is already the 7th in Kampala: due today, not overdue.
    expect(calendarDaysBetween(new Date("2026-12-06T22:30:00Z"), TODAY, ZONE)).toBe(0);
    // 20:30 UTC on the 6th is 23:30 on the 6th in Kampala: one day overdue, though under 24 hours ago.
    expect(calendarDaysBetween(new Date("2026-12-06T20:30:00Z"), TODAY, ZONE)).toBe(1);
  });
});

describe("ageReceivables", () => {
  const docs = [
    { clientId: "a", clientName: "Acme", owed: 100_000, dueDate: day("2026-12-20"), issuedAt: day("2026-12-01") },
    { clientId: "a", clientName: "Acme", owed: 50_000, dueDate: day("2026-11-01"), issuedAt: day("2026-10-01") },
    { clientId: "b", clientName: "Kato John", owed: 400_000, dueDate: null, issuedAt: day("2026-06-01") },
    { clientId: "b", clientName: "Kato John", owed: 0, dueDate: day("2026-01-01"), issuedAt: day("2026-01-01") },
    { clientId: null, clientName: "No client on the document", owed: 20_000, dueDate: null, issuedAt: day("2026-12-05") },
  ];
  const aged = ageReceivables(docs, TODAY, { zone: ZONE, currency: "UGX" });

  test("one row per client, the largest debt first", () => {
    expect(aged.rows.map((r) => r.client)).toEqual(["Kato John", "Acme", "No client on the document"]);
  });

  test("each document lands in one band and a row adds up to its total", () => {
    const acme = aged.rows.find((r) => r.clientId === "a");
    expect(acme).toMatchObject({ notDue: 100_000, d31to60: 50_000, d1to30: 0, total: 150_000, documents: 2 });
    for (const row of aged.rows) {
      expect(row.notDue + row.d1to30 + row.d31to60 + row.d61to90 + row.over90).toBe(row.total);
    }
  });

  test("a document owing nothing is not counted", () => {
    expect(aged.rows.find((r) => r.clientId === "b")).toMatchObject({ over90: 400_000, total: 400_000, documents: 1 });
  });

  test("the totals are the sum of the rows", () => {
    expect(aged.totals).toMatchObject({ notDue: 100_000, d1to30: 20_000, d31to60: 50_000, d61to90: 0, over90: 400_000, total: 570_000, documents: 4 });
  });

  test("nothing owed gives no rows and zero totals", () => {
    const none = ageReceivables([], TODAY, { zone: ZONE, currency: "UGX" });
    expect(none.rows).toEqual([]);
    expect(none.totals.total).toBe(0);
  });
});
