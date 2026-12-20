/**
 * A spreadsheet of leads: who is brought in, who is left out and why, and
 * what the breakdown of sources and lost reasons says.
 */
import { expect, test } from "bun:test";

import { mapColumns, parseCsv } from "@/lib/import/csv";
import { type ExistingLead, LEAD_COLUMNS, leadSourceFrom, planLeadImport } from "@/lib/import/leads";
import { lostReasonBreakdown, sourceBreakdown } from "@/lib/leads/breakdown";

function plan(csv: string, existing: Array<string | ExistingLead> = []) {
  const [headers, ...lines] = parseCsv(csv);
  const existingLeads = existing.map((e, i) => (typeof e === "string" ? { id: `lead_${i}`, phone: e, status: "NEW" as const } : e));
  return planLeadImport({ lines, col: mapColumns(headers, LEAD_COLUMNS), existingLeads });
}

test("a line becomes a lead with what the file says about it", () => {
  const { leads, skipped } = plan("Name,Phone,Email,Company,Interest,Source,Value,Notes\nJane Akello,0772123456,jane@example.com,Akello Traders,Laptop screen,Facebook,\"UGX 450,000\",Call after 5\n");
  expect(skipped).toEqual([]);
  expect(leads).toEqual([{
    fullName: "Jane Akello", phone: "0772123456", email: "jane@example.com", organization: "Akello Traders",
    interest: "Laptop screen", source: "SOCIAL_MEDIA", estimatedValue: 450000, notes: "Call after 5", followUpDay: null,
  }]);
});

test("a number that is already a lead is skipped and said so, however it was typed", () => {
  const { leads, skipped } = plan("Name,Phone\nJane,+256772123456\nBrian,0700111222\n", ["0772 123456".replace(" ", "")]);
  expect(leads.map((l) => l.fullName)).toEqual(["Brian"]);
  expect(skipped).toEqual([{ line: 2, reason: "Phone +256772123456 is already a lead" }]);
});

test("the same number twice in one file comes in once", () => {
  const { leads, skipped } = plan("Name,Phone\nJane,0772123456\nJane again,256772123456\n");
  expect(leads.map((l) => l.fullName)).toEqual(["Jane"]);
  expect(skipped).toEqual([{ line: 3, reason: "Phone 256772123456 is in this file twice" }]);
});

test("a line without a name, a number or a usable email is skipped; the rest still come in", () => {
  const { leads, skipped } = plan("Name,Phone,Email\n,0772000001,\nNo Phone,,\nBad Mail,0772000003,not-an-email\nGood,0772000004,\n");
  expect(leads.map((l) => l.fullName)).toEqual(["Good"]);
  expect(skipped).toEqual([
    { line: 2, reason: "No name" },
    { line: 3, reason: "No phone number" },
    { line: 4, reason: "Email not-an-email is not valid" },
  ]);
});

test("only a name and a phone are needed; a missing or odd value is left empty", () => {
  const { leads } = plan("Full name;Mobile;Budget\nSam;0772000009;none\n");
  expect(leads).toEqual([{ fullName: "Sam", phone: "0772000009", email: null, organization: null, interest: null, source: "OTHER", estimatedValue: null, notes: null, followUpDay: null }]);
});

test("a follow-up date comes in with a new lead, however the file writes it", () => {
  const { leads, skipped } = plan(
    "Name,Phone,Follow up on\nAnn,0772000011,2026-12-22\nBen,0772000012,22/12/2026\nCal,0772000013,22 Dec 2026\nDan,0772000014,\nEve,0772000015,next week\n",
  );
  expect(leads.map((l) => [l.fullName, l.followUpDay])).toEqual([
    ["Ann", "2026-12-22"], ["Ben", "2026-12-22"], ["Cal", "2026-12-22"], ["Dan", null],
  ]);
  expect(skipped).toEqual([{ line: 6, reason: "Follow-up date next week is not a date" }]);
});

test("a dated line for a lead already in care sets that lead's date and adds nothing", () => {
  const existing: ExistingLead[] = [
    { id: "open", phone: "0772123456", status: "CONTACTED" },
    { id: "won", phone: "0700999888", status: "WON" },
  ];
  const { leads, followUps, skipped } = plan(
    "Name,Phone,Follow up date\n,+256772123456,23/12/2026\nWon One,0700999888,23/12/2026\nNo Date,0772123456,\nAgain,0772123456,24/12/2026\n",
    existing,
  );
  expect(leads).toEqual([]);
  expect(followUps).toEqual([{ id: "open", phone: "+256772123456", day: "2026-12-23", line: 2 }]);
  expect(skipped).toEqual([
    { line: 3, reason: "Phone 0700999888 is a won lead; no date set" },
    { line: 4, reason: "Phone 0772123456 is already a lead" },
    { line: 5, reason: "Phone 0772123456 is in this file twice" },
  ]);
});

test("a source is read from the words people use for it", () => {
  expect(leadSourceFrom("Walk in")).toBe("WALK_IN");
  expect(leadSourceFrom("REFERRED")).toBe("REFERRAL");
  expect(leadSourceFrom("web site")).toBe("WEBSITE");
  expect(leadSourceFrom("Instagram")).toBe("SOCIAL_MEDIA");
  expect(leadSourceFrom("radio advert")).toBe("OTHER");
  expect(leadSourceFrom("")).toBe("OTHER");
});

test("sources: the win rate is won out of those decided, and open leads do not count against it", () => {
  const rows = sourceBreakdown([
    { source: "REFERRAL", status: "WON", count: 3 },
    { source: "REFERRAL", status: "LOST", count: 1 },
    { source: "REFERRAL", status: "NEW", count: 6 },
    { source: "WEBSITE", status: "CONTACTED", count: 4 },
    { source: "WALK_IN", status: "LOST", count: 2 },
    { source: "WALK_IN", status: "STALE", count: 1 },
  ]);
  expect(rows).toEqual([
    { source: "REFERRAL", leads: 10, won: 3, lost: 1, open: 6, winRate: 75 },
    { source: "WEBSITE", leads: 4, won: 0, lost: 0, open: 4, winRate: null },
    { source: "WALK_IN", leads: 3, won: 0, lost: 2, open: 0, winRate: 0 },
  ]);
});

test("lost reasons: most common first, with no reason as its own row", () => {
  expect(lostReasonBreakdown([
    { reason: "Price too high", count: 5 },
    { reason: null, count: 2 },
    { reason: " ", count: 1 },
    { reason: "Bad timing", count: 2 },
  ])).toEqual([
    { reason: "Price too high", count: 5, share: 50 },
    { reason: "No reason given", count: 3, share: 30 },
    { reason: "Bad timing", count: 2, share: 20 },
  ]);
  expect(lostReasonBreakdown([])).toEqual([]);
});
