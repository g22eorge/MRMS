/**
 * Follow-up dates set many at a time: how a spreadsheet's date is read, which
 * days count as working days, and how a pile of leads is spread over them.
 */
import { expect, test } from "bun:test";

import { followUpMoment, isWorkingDay, nextWorkingDay, parseFollowUpDate, spreadFollowUps, ugandaHolidays } from "@/lib/leads/follow-up-dates";

test("a date is read however a spreadsheet writes it, day first when it is numbers", () => {
  for (const text of ["2027-01-05", "5/1/2027", "05/01/2027", "05-01-27", "5 Jan 2027", "5th January 2027", "Jan 5, 2027", "05-Jan-2027"]) {
    expect([text, parseFollowUpDate(text)]).toEqual([text, "2027-01-05"]);
  }
});

test("anything that is not a real day is not a date", () => {
  for (const text of ["", "next week", "31/02/2027", "2027-13-01", "5 Foo 2027", "12345"]) {
    expect([text, parseFollowUpDate(text)]).toEqual([text, null]);
  }
});

test("a date is saved as midday in Kampala", () => {
  expect(followUpMoment("2027-01-05").toISOString()).toBe("2027-01-05T09:00:00.000Z");
});

test("Sundays and Uganda's public holidays, Easter included, are not working days", () => {
  expect(isWorkingDay("2026-12-20")).toBe(false); // Sunday
  expect(isWorkingDay("2026-12-21")).toBe(true);
  expect(isWorkingDay("2026-12-25")).toBe(false);
  expect(isWorkingDay("2026-12-26")).toBe(false); // Boxing Day, a Saturday
  expect(isWorkingDay("2027-01-26")).toBe(false);
  expect(ugandaHolidays(2027).has("2027-03-26")).toBe(true); // Good Friday
  expect(ugandaHolidays(2027).has("2027-03-29")).toBe(true); // Easter Monday
  expect(nextWorkingDay("2026-12-25")).toBe("2026-12-28");
  expect(nextWorkingDay("2026-12-31")).toBe("2026-12-31");
  expect(nextWorkingDay("2027-01-01")).toBe("2027-01-02");
});

test("leads are spread so many a working day, in the order given", () => {
  const ids = Array.from({ length: 9 }, (_, i) => `l${i + 1}`);
  const plan = spreadFollowUps(ids, "2026-12-24", 4);
  expect(plan.map((p) => p.day)).toEqual([
    "2026-12-24", "2026-12-24", "2026-12-24", "2026-12-24",
    "2026-12-28", "2026-12-28", "2026-12-28", "2026-12-28",
    "2026-12-29",
  ]);
  expect(plan.map((p) => p.id)).toEqual(ids);
  expect(spreadFollowUps(["a", "b"], "2026-12-20", 0).map((p) => p.day)).toEqual(["2026-12-21", "2026-12-22"]);
});
