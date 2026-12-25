/** New, active, going quiet or lost: the dates, then the reading of them. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clientStage, parseClientStage, wentQuietThisWeek } from "@/lib/clients/stage-rules";
import { clientWeek, stagedClients } from "@/lib/clients/stages";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

const NOW = new Date("2026-12-28T04:30:00Z");
const on = (day: string) => new Date(`${day}T09:00:00Z`);
const visits = (first: string, last: string, hasOpenJob = false) => ({ first: on(first), last: on(last), visits: 2, hasOpenJob });

describe("the stage", () => {
  test("follows the first and last visit", () => {
    expect(clientStage(visits("2026-12-01", "2026-12-01"), NOW)).toBe("new");
    expect(clientStage(visits("2026-05-01", "2026-10-01"), NOW)).toBe("active");
    expect(clientStage(visits("2026-05-01", "2026-09-27"), NOW)).toBe("quiet");
    expect(clientStage(visits("2026-05-01", "2026-06-27"), NOW)).toBe("lost");
  });
  test("a job still open keeps an old client active", () => {
    expect(clientStage(visits("2026-05-01", "2026-05-01", true), NOW)).toBe("active");
  });
  test("counts a client as gone quiet only in the week it happened", () => {
    expect(wentQuietThisWeek(visits("2026-05-01", "2026-09-25"), NOW)).toBe(true);
    expect(wentQuietThisWeek(visits("2026-05-01", "2026-09-10"), NOW)).toBe(false);
    expect(wentQuietThisWeek(visits("2026-05-01", "2026-10-10"), NOW)).toBe(false);
  });
  test("an unknown filter shows who is going quiet", () => {
    expect(parseClientStage("nonsense")).toBe("quiet");
    expect(parseClientStage("lost")).toBe("lost");
  });
});

describe("reading the clients", () => {
  let db: Awaited<ReturnType<typeof setupTestDb>>;
  let orgId: string, otherOrgId: string, branchId: string, userId: string;
  let seq = 0;
  const stamp = Date.now();
  const client = (org = orgId) => db.client.create({ data: { orgId: org, fullName: `C${(seq += 1)}`, phone: `07${String(stamp).slice(-6)}${String(seq).padStart(2, "0")}` } });
  const job = async (clientId: string, receivedAt: Date, status = "COMPLETED", org = orgId, branch = branchId, by = userId) =>
    db.job.create({ data: { orgId: org, branchId: branch, clientId, createdById: by, receivedAt, status, jobNumber: `TEST-STG-${stamp}-${(seq += 1)}`, deviceType: "PHONE_ANDROID", brand: "T", model: "D", issueDescription: "x" } as never });

  beforeAll(async () => {
    db = await setupTestDb();
    orgId = (await createOrg(db, `stages-${stamp}`)).id;
    otherOrgId = (await createOrg(db, `stages-other-${stamp}`)).id;
    branchId = await mainBranch(db, orgId);
    userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  });
  afterAll(async () => { await teardownTestDb(); });

  test("joins jobs, sales and invoices, and leaves out cancelled ones, strangers and other businesses", async () => {
    const [quiet, bought, billed, cancelled, never, open] = await Promise.all([client(), client(), client(), client(), client(), client()]);
    await job(quiet.id, on("2026-05-01"));
    await job(quiet.id, on("2026-09-25"));
    await job(bought.id, on("2026-05-01"));
    await job(open.id, on("2026-05-01"), "IN_REPAIR");
    await db.sale.create({ data: { orgId, branchId, clientId: bought.id, saleNumber: `TEST-STG-S1-${stamp}`, createdAt: on("2026-12-10") } });
    await db.sale.create({ data: { orgId, branchId, clientId: cancelled.id, saleNumber: `TEST-STG-S2-${stamp}`, createdAt: on("2026-12-10"), status: "VOID" } });
    await db.invoice.create({ data: { orgId, branchId, clientId: billed.id, invoiceNumber: `TEST-STG-I1-${stamp}`, issuedAt: on("2026-12-24"), totalAmount: 100 } });
    const theirs = await client(otherOrgId);
    const theirUser = await createUser(db, otherOrgId, { role: "ADMIN" });
    await job(theirs.id, on("2026-12-24"), "COMPLETED", otherOrgId, await mainBranch(db, otherOrgId), theirUser.id);

    const read = await stagedClients(orgId, NOW);
    const stages = Object.fromEntries(read.map((c) => [c.clientId, c.stage]));
    expect(stages).toEqual({ [quiet.id]: "quiet", [bought.id]: "active", [billed.id]: "new", [open.id]: "active" });
    expect(stages[never.id]).toBeUndefined();
    expect(read.find((c) => c.clientId === quiet.id)?.visits).toBe(2);
    expect(clientWeek(read, NOW)).toEqual({ newThisWeek: 1, quietThisWeek: 1 });
  });
});
