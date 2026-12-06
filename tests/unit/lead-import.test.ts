/**
 * A spreadsheet of leads: who is brought in, who is left out and why, and
 * what the breakdown of sources and lost reasons says.
 */
import { expect, test } from "bun:test";

import { mapColumns, parseCsv } from "@/lib/import/csv";
import { LEAD_COLUMNS, leadSourceFrom, planLeadImport } from "@/lib/import/leads";
import { lostReasonBreakdown, sourceBreakdown } from "@/lib/leads/breakdown";

function plan(csv: string, existingPhones: string[] = []) {
  const [headers, ...lines] = parseCsv(csv);
  return planLeadImport({ lines, col: mapColumns(headers, LEAD_COLUMNS), existingPhones });
}

test("a line becomes a lead with what the file says about it", () => {
  const { leads, skipped } = plan("Name,Phone,Email,Company,Interest,Source,Value,Notes\nJane Akello,0772123456,jane@example.com,Akello Traders,Laptop screen,Facebook,\"UGX 450,000\",Call after 5\n");
  expect(skipped).toEqual([]);
  expect(leads).toEqual([{
    fullName: "Jane Akello", phone: "0772123456", email: "jane@example.com", organization: "Akello Traders",
    interest: "Laptop screen", source: "SOCIAL_MEDIA", estimatedValue: 450000, notes: "Call after 5",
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
  expect(leads).toEqual([{ fullName: "Sam", phone: "0772000009", email: null, organization: null, interest: null, source: "OTHER", estimatedValue: null, notes: null }]);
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
