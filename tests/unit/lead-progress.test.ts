/**
 * Each person's leads by stage and what they won and lost in a period
 * (lib/leads/person-progress.ts), and leads-won targets counting them
 * (lib/targets/actuals.ts).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadLeadProgressByPerson } from "@/lib/leads/person-progress";
import { loadTargetActuals } from "@/lib/targets/actuals";
import { targetPeriodRange } from "@/lib/targets/person-revenue";

import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let branchId = "";
let ann = "";
let ben = "";
let n = 0;

const MAY = targetPeriodRange("2026-05", "Africa/Kampala")!;
const inMay = new Date("2026-05-10T09:00:00Z");
const inJune = new Date("2026-06-10T09:00:00Z");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "lead-progress")).id;
  branchId = await mainBranch(db, orgId);
  ann = (await createUser(db, orgId, { role: "SALES" })).id;
  ben = (await createUser(db, orgId, { role: "SALES" })).id;
  const lead = (data: Record<string, unknown>) =>
    db.lead.create({ data: { orgId, branchId, fullName: `Lead ${n++}`, phone: `0700${String(n).padStart(6, "0")}`, ...data } as never });
  // Ann: two open (one assigned, one she added and nobody holds), one won in May, one won in June, one lost in May.
  await lead({ assignedToId: ann, status: "NEW" });
  await lead({ createdById: ann, status: "QUALIFIED" });
  await lead({ assignedToId: ann, status: "WON", convertedAt: inMay });
  await lead({ assignedToId: ann, status: "WON", convertedAt: inJune });
  await lead({ assignedToId: ann, status: "LOST", closedAt: inMay });
  // Added by Ann but assigned to Ben: Ben's.
  await lead({ createdById: ann, assignedToId: ben, status: "WON", convertedAt: inMay });
});
afterAll(teardownTestDb);

test("leads belong to whoever holds them, or whoever added them when nobody does", async () => {
  const may = await loadLeadProgressByPerson({ orgId, range: MAY });
  expect(may.people.get(ann)).toEqual({ open: { NEW: 1, CONTACTED: 0, QUALIFIED: 1, PROPOSAL_SENT: 0 }, openTotal: 2, won: 1, lost: 1 });
  expect(may.people.get(ben)?.won).toBe(1);
  expect(may.wonTotal).toBe(2);
});

test("asking for some people leaves the others out", async () => {
  const may = await loadLeadProgressByPerson({ orgId, range: MAY, userIds: [ben] });
  expect(may.people.has(ann)).toBe(false);
  expect(may.people.get(ben)?.won).toBe(1);
});

test("a leads-won target counts the person's leads won in its period", async () => {
  const target = { metric: "LEADS_CONVERTED", entityType: "USER", userId: ann, branchId: null, departmentId: null, actualValue: 0 };
  const company = { ...target, entityType: "COMPANY", userId: null };
  const actualOf = await loadTargetActuals({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", label: "2026-05", targets: [target, company] });
  expect(actualOf(target)).toBe(1);
  expect(actualOf(company)).toBe(2);
  const year = await loadTargetActuals({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", label: "2026", targets: [target] });
  expect(year(target)).toBe(2);
});

test("a measure that is not counted keeps the figure stored on the target", async () => {
  const stored = { metric: "CUSTOMER_SATISFACTION", entityType: "USER", userId: ann, branchId: null, departmentId: null, actualValue: 4 };
  const actualOf = await loadTargetActuals({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", label: "2026-05", targets: [stored] });
  expect(actualOf(stored)).toBe(4);
});
