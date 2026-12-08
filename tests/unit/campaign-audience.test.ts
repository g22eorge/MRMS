/**
 * Who a campaign goes to, against the database. The rules being protected:
 * a person who asked not to get offers is never added, nobody is added to
 * one campaign twice, another organisation's people are never reachable, and
 * each group means what its name says.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mainBranch } from "./helpers";

const { addAudience, audienceLabel, audienceMembers, findPeople, leadsMatching, monthsBefore, parseAudience } = await import("@/lib/campaigns/audience");
const { setupTestDb, teardownTestDb, createOrg, createUser } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrgId: string;
let userId: string;
let seq = 0;

const NOW = new Date("2026-12-06T09:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `audience-${Date.now()}`)).id;
  otherOrgId = (await createOrg(db, `audience-other-${Date.now()}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(async () => {
  await teardownTestDb();
});

function phone() {
  seq += 1;
  return `07${String(Date.now()).slice(-6)}${String(seq).padStart(2, "0")}`;
}
async function client(name: string, extra: { org?: string; optedOut?: boolean } = {}) {
  return db.client.create({ data: { orgId: extra.org ?? orgId, fullName: name, phone: phone(), campaignOptOutAt: extra.optedOut ? NOW : null } });
}
async function job(clientId: string, createdAt: Date, rating?: number) {
  const row = await db.job.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), clientId, createdById: userId, receivedAt: createdAt, jobNumber: `TEST-AUD-${Date.now()}-${(seq += 1)}`,
      status: "RECEIVED", deviceType: "PHONE_ANDROID", brand: "Test", model: "Device", issueDescription: "Test issue",
    } as never,
  });
  if (rating) await db.jobFeedback.create({ data: { orgId, jobId: row.id, rating } });
  return row;
}
async function lead(name: string, extra: Record<string, unknown> = {}) {
  return db.lead.create({ data: { orgId, branchId: await mainBranch(db, orgId), fullName: name, phone: phone(), createdAt: daysAgo(60), ...extra } as never });
}
async function campaign() {
  return db.campaign.create({ data: { orgId, branchId: await mainBranch(db, orgId), name: `Offer ${(seq += 1)}`, type: "SMS", body: "Hi {name}", createdById: userId } });
}
const form = (fields: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const v of [value].flat()) fd.append(key, v);
  return fd;
};

test("a form names a group, and an unknown choice names none", () => {
  expect(parseAudience(form({ kind: "leads", interest: "Hot", stage: "", source: "REFERRAL" }))).toEqual({ kind: "leads", interest: "Hot", stage: null, source: "REFERRAL" });
  // A closed stage is not a group to send offers to.
  expect(parseAudience(form({ kind: "leads", stage: "LOST" }))).toEqual({ kind: "leads", interest: null, stage: null, source: null });
  expect(parseAudience(form({ kind: "clients", pick: "quiet", months: "6" }))).toEqual({ kind: "clients", pick: "quiet", months: 6 });
  expect(parseAudience(form({ kind: "clients", pick: "quiet", months: "7" }))).toBeNull();
  expect(parseAudience(form({ kind: "clients", pick: "everyone" }))).toBeNull();
  expect(parseAudience(form({ kind: "hand", clientId: ["a", "a", "b"], leadId: "c" }))).toEqual({ kind: "hand", clientIds: ["a", "b"], leadIds: ["c"] });
  expect(parseAudience(form({ kind: "hand" }))).toBeNull();
  expect(parseAudience(form({}))).toBeNull();
});

test("each group is named in plain words", () => {
  expect(audienceLabel({ kind: "leads", interest: "Hot", stage: null, source: "REFERRAL" })).toBe("Hot open leads from Referral");
  expect(audienceLabel({ kind: "leads", interest: null, stage: "QUALIFIED", source: null })).toBe("Open leads at Qualified");
  expect(audienceLabel({ kind: "clients", pick: "quiet", months: 12 })).toBe("Clients not seen for 12 months");
  expect(audienceLabel({ kind: "clients", pick: "recent", months: 3 })).toBe("Clients who came in during the last 3 months");
  expect(audienceLabel({ kind: "hand", clientIds: ["a"], leadIds: [] })).toBe("1 person picked by hand");
});

test("months are counted on the calendar, and the 31st falls back to a month's last day", () => {
  expect(monthsBefore(new Date("2026-12-06T09:00:00Z"), 3).toISOString()).toBe("2026-09-06T09:00:00.000Z");
  expect(monthsBefore(new Date("2026-12-31T09:00:00Z"), 3).toISOString()).toBe("2026-09-30T09:00:00.000Z");
  expect(monthsBefore(new Date("2026-02-10T09:00:00Z"), 6).toISOString()).toBe("2025-08-10T09:00:00.000Z");
});

test("leads are chosen by how warm they are, their stage and their source", () => {
  const base = { estimatedValue: null, followUpAt: null, createdAt: daysAgo(60), source: "WALK_IN" as const };
  const leads = [
    // Proposal sent, spoken to yesterday, a value on it: 50 + 30 + 10 = hot.
    { ...base, id: "hot", status: "PROPOSAL_SENT" as const, estimatedValue: 500_000, lastActivityAt: daysAgo(1) },
    // Qualified and quiet for a month: 40 = warm.
    { ...base, id: "warm", status: "QUALIFIED" as const, lastActivityAt: daysAgo(30), source: "REFERRAL" as const },
    // New and never touched: 10 = cold.
    { ...base, id: "cold", status: "NEW" as const, lastActivityAt: null },
    { ...base, id: "won", status: "WON" as const, lastActivityAt: daysAgo(1) },
  ];
  const ids = (a: { interest?: "Hot" | "Warm" | "Cold"; stage?: "QUALIFIED"; source?: "REFERRAL" }) =>
    leadsMatching(leads, { kind: "leads", interest: a.interest ?? null, stage: a.stage ?? null, source: a.source ?? null }, NOW).map((l) => l.id);

  expect(ids({})).toEqual(["hot", "warm", "cold"]);
  expect(ids({ interest: "Hot" })).toEqual(["hot"]);
  expect(ids({ interest: "Warm" })).toEqual(["warm"]);
  expect(ids({ interest: "Cold" })).toEqual(["cold"]);
  expect(ids({ stage: "QUALIFIED" })).toEqual(["warm"]);
  expect(ids({ source: "REFERRAL" })).toEqual(["warm"]);
  expect(ids({ interest: "Hot", source: "REFERRAL" })).toEqual([]);
});

test("clients by when they last came in, and by how they rated a job", async () => {
  const recent = await client("Recent Rita");
  await job(recent.id, daysAgo(20));
  const quiet = await client("Quiet Quentin");
  await job(quiet.id, daysAgo(400), 5);
  const returned = await client("Returned Ruth");
  await job(returned.id, daysAgo(500));
  await job(returned.id, daysAgo(10), 2);
  const never = await client("Never Nora");
  const optedOut = await client("Stopped Sam", { optedOut: true });
  await job(optedOut.id, daysAgo(20), 5);
  const c = await campaign();
  const mine = new Set([recent.id, quiet.id, returned.id, never.id, optedOut.id]);
  const members = async (audience: Parameters<typeof audienceMembers>[2]) =>
    (await audienceMembers(orgId, c.id, audience, NOW)).clientIds.filter((id) => mine.has(id)).sort();
  const sorted = (...rows: { id: string }[]) => rows.map((r) => r.id).sort();

  expect(await members({ kind: "clients", pick: "recent", months: 3 })).toEqual(sorted(recent, returned));
  // Someone who came back last week is not "not seen", whatever came before.
  expect(await members({ kind: "clients", pick: "quiet", months: 6 })).toEqual(sorted(quiet));
  // Someone who has never been a customer has not gone quiet.
  expect(await members({ kind: "clients", pick: "quiet", months: 12 })).toEqual(sorted(quiet));
  expect(await members({ kind: "clients", pick: "happy" })).toEqual(sorted(quiet));
  expect(await members({ kind: "clients", pick: "all" })).toEqual(sorted(recent, quiet, returned, never));
});

test("a sale counts as coming in, unless it was cancelled", async () => {
  const buyer = await client("Buyer Ben");
  const cancelled = await client("Cancelled Cara");
  const sale = async (clientId: string, status: string) =>
    db.sale.create({ data: { orgId, branchId: await mainBranch(db, orgId), clientId, createdById: userId, status, saleNumber: `TEST-AUD-S-${Date.now()}-${(seq += 1)}`, createdAt: daysAgo(15) } as never });
  await sale(buyer.id, "PAID");
  await sale(cancelled.id, "VOID");
  const c = await campaign();

  const { clientIds } = await audienceMembers(orgId, c.id, { kind: "clients", pick: "recent", months: 3 }, NOW);

  expect(clientIds).toContain(buyer.id);
  expect(clientIds).not.toContain(cancelled.id);
});

test("adding a group skips people already on the campaign, and adding it twice adds nobody", async () => {
  const a = await lead("Lead Ada", { source: "WEBSITE" });
  const b = await lead("Lead Bo", { source: "WEBSITE" });
  const stopped = await lead("Lead Cy", { source: "WEBSITE", campaignOptOutAt: NOW });
  const won = await lead("Lead Di", { source: "WEBSITE", status: "WON" });
  const c = await campaign();
  await db.campaignContact.create({ data: { orgId, campaignId: c.id, leadId: a.id } });
  const audience = { kind: "leads", interest: null, stage: null, source: "WEBSITE" } as const;

  expect(await addAudience(orgId, c.id, audience, NOW)).toBe(1);
  expect(await addAudience(orgId, c.id, audience, NOW)).toBe(0);

  const on = (await db.campaignContact.findMany({ where: { campaignId: c.id }, select: { leadId: true } })).map((r) => r.leadId).sort();
  expect(on).toEqual([a.id, b.id].sort());
  expect(on).not.toContain(stopped.id);
  expect(on).not.toContain(won.id);
});

test("picking by hand cannot reach another organisation, or someone who opted out", async () => {
  const mine = await client("Hand Hana");
  const stopped = await client("Hand Stopped", { optedOut: true });
  const theirs = await client("Hand Other", { org: otherOrgId });
  const c = await campaign();

  const added = await addAudience(orgId, c.id, { kind: "hand", clientIds: [mine.id, stopped.id, theirs.id], leadIds: [] }, NOW);

  expect(added).toBe(1);
  const on = await db.campaignContact.findMany({ where: { campaignId: c.id }, select: { clientId: true } });
  expect(on.map((r) => r.clientId)).toEqual([mine.id]);
});

test("searching for a person says who is already added and who opted out, and stays inside the organisation", async () => {
  const tag = `Zed${Date.now()}`;
  const free = await client(`${tag} Free`);
  const added = await client(`${tag} Added`);
  await client(`${tag} Stopped`, { optedOut: true });
  await client(`${tag} Elsewhere`, { org: otherOrgId });
  const open = await lead(`${tag} Lead`);
  await lead(`${tag} Lost`, { status: "LOST" });
  const c = await campaign();
  await db.campaignContact.create({ data: { orgId, campaignId: c.id, clientId: added.id } });

  const found = await findPeople(orgId, c.id, tag.toLowerCase());

  expect(found.map((p) => [p.name, p.kind, p.note])).toEqual([
    [`${tag} Added`, "client", "added"],
    [`${tag} Free`, "client", null],
    [`${tag} Stopped`, "client", "opted out"],
    [`${tag} Lead`, "lead", null],
  ]);
  expect(found.find((p) => p.name === `${tag} Free`)?.id).toBe(free.id);
  expect(found.find((p) => p.kind === "lead")?.id).toBe(open.id);
  expect(await findPeople(orgId, c.id, "z")).toEqual([]);
});

test("a campaign's lead groups are its own branch's leads; clients are shared", async () => {
  const other = (await db.branch.create({ data: { orgId, name: `Other ${Date.now()}` } as never })).id;
  const here = await lead("Branch Lead Here", { status: "NEW" });
  const there = await lead("Branch Lead There", { status: "NEW", branchId: other });
  const c = await campaign();
  const members = await audienceMembers(orgId, c.id, { kind: "leads", interest: null, stage: null, source: null });
  expect(members.leadIds).toContain(here.id);
  expect(members.leadIds).not.toContain(there.id);
  const found = await findPeople(orgId, c.id, "Branch Lead");
  expect(found.map((p) => p.id)).toEqual([here.id]);
  const byHand = await audienceMembers(orgId, c.id, { kind: "hand", clientIds: [], leadIds: [here.id, there.id] });
  expect(byHand.leadIds).toEqual([here.id]);
});
