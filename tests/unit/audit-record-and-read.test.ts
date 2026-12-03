import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { recordAudit } from "@/lib/audit/record";
import { auditCsvHeader, auditCsvPages } from "@/lib/audit/read";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgId = `org_audit_${stamp}`;
const other = `org_audit_other_${stamp}`;
const userId = `user_audit_${stamp}`;
let jobId = "";

async function setup() {
  await prisma.organization.createMany({ data: [{ id: orgId, name: "Audit Org", slug: orgId }, { id: other, name: "Other Org", slug: other }] });
  await prisma.user.create({ data: { id: userId, name: "Auditor", email: `${userId}@example.test`, orgId, role: "ADMIN" } });
  const client = await prisma.client.create({ data: { orgId, fullName: "C", phone: `07${String(stamp).slice(-8)}` } });
  const job = await prisma.job.create({
    data: {
      orgId, jobNumber: `AUD-${stamp}`, clientId: client.id, deviceType: "TABLET", brand: "B", model: "M",
      issueDescription: "x", createdById: userId,
    },
  });
  jobId = job.id;
}

afterAll(async () => {
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: [orgId, other] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, other] } } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

async function collect(pages: AsyncGenerator<string>) {
  let out = "";
  for await (const chunk of pages) out += chunk;
  return out.split("\n").filter(Boolean);
}

describe("recordAudit", () => {
  test("an entry about a job goes to the job's history; any other goes to the system record", async () => {
    await setup();

    expect(await recordAudit({ orgId, actorUserId: userId, jobId, entityType: "Job", entityId: jobId, action: "NOTE_ADDED", summary: "Called the client" })).toBe(true);
    expect(await recordAudit({ orgId, actorUserId: userId, entityType: "Branch", entityId: "b1", action: "BRANCH_CREATED", summary: "Branch Kampala created" })).toBe(true);

    const history = await prisma.auditLog.findMany({ where: { jobId } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ orgId, userId, action: "NOTE_ADDED", detail: "Called the client" });
    const system = await prisma.systemAuditEvent.findMany({ where: { orgId } });
    expect(system.map((e) => e.action)).toEqual(["BRANCH_CREATED"]);
  });

  test("a write that fails is reported as failed, not passed off as written", async () => {
    // A job entry needs a real user; this one names none that exists.
    const written = await recordAudit({ orgId, actorUserId: `nobody_${stamp}`, jobId, entityType: "Job", entityId: jobId, action: "X" });
    expect(written).toBe(false);
  });

  test("inside the caller's transaction a failed write fails the transaction", async () => {
    await expect(
      prisma.$transaction((tx) => recordAudit({ orgId, actorUserId: `nobody_${stamp}`, jobId, entityType: "Job", entityId: jobId, action: "X" }, tx)),
    ).rejects.toThrow();
  });
});

describe("the audit export", () => {
  test("carries both records for the organisation, and nothing of another's", async () => {
    await recordAudit({ orgId: other, entityType: "Branch", entityId: "b9", action: "OTHER_ORG_EVENT" });

    const lines = await collect(auditCsvPages({ orgId }));

    expect(lines.some((l) => l.includes("BRANCH_CREATED") && l.includes(",system,"))).toBe(true);
    expect(lines.some((l) => l.includes("NOTE_ADDED") && l.includes(",job,") && l.includes(`AUD-${stamp}`))).toBe(true);
    expect(lines.some((l) => l.includes("OTHER_ORG_EVENT"))).toBe(false);
    expect(auditCsvHeader.split(",")).toContain("source");
  });

  test("does not stop at one page", async () => {
    await prisma.systemAuditEvent.createMany({
      data: Array.from({ length: 7 }, (_, i) => ({ orgId, entityType: "T", entityId: String(i), action: "PAGED_EVENT" })),
    });

    const lines = await collect(auditCsvPages({ orgId, action: "PAGED_EVENT", pageSize: 3 }));

    expect(lines).toHaveLength(7);
    expect(new Set(lines).size).toBe(7);
  });

  test("the route answers an error as an error, not as an empty file", () => {
    const route = readFileSync("app/api/audit/export/route.ts", "utf8");
    expect(route).not.toContain(".catch(() => [])");
    expect(route).not.toContain("take: 1000");
    expect(route).toContain("status: 500");
  });
});

describe("one writer for each record", () => {
  test("nothing outside the audit module writes either audit table", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { walk(path); continue; }
        if (!/\.(ts|tsx)$/.test(name) || path.startsWith("lib/audit/")) continue;
        if (/\b(auditLog|systemAuditEvent)\s*\.\s*(create|createMany|upsert)\b/.test(readFileSync(path, "utf8"))) offenders.push(path);
      }
    };
    walk("app");
    walk("lib");
    expect(offenders).toEqual([]);
  });
});
