import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { recordAudit } from "@/lib/audit/record";
import { auditCsvHeader, auditCsvPages, readableRecord, withoutContactDetails } from "@/lib/audit/read";
import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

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
      orgId, branchId: await mainBranch(prisma, orgId), jobNumber: `AUD-${stamp}`, clientId: client.id, deviceType: "TABLET", brand: "B", model: "M",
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

    // Codes are written as words, and each row says which part it is from.
    expect(lines.some((l) => l.includes("Branch created") && l.includes('"Settings, billing and documents"'))).toBe(true);
    expect(lines.some((l) => l.includes("Note added") && l.includes(",Job history,") && l.includes(`AUD-${stamp}`))).toBe(true);
    expect(lines.some((l) => l.includes("OTHER_ORG_EVENT") || l.includes("Other org event"))).toBe(false);
    expect(auditCsvHeader().split(",")).toContain("Part of the record");
  });

  test("names the person, never their id, and names the business only for the platform", async () => {
    const own = await collect(auditCsvPages({ orgId }));
    expect(own.some((l) => l.includes(",Auditor,"))).toBe(true);
    expect(own.some((l) => l.includes(userId) || l.includes(orgId))).toBe(false);
    expect(auditCsvHeader()).toBe("When,Part of the record,Who,What was done,Record,Record number,Summary,Before,After");

    const platform = await collect(auditCsvPages({ orgId }, { withBusiness: true }));
    expect(auditCsvHeader({ withBusiness: true }).split(",")).toContain("Business");
    expect(platform.some((l) => l.includes(",Audit Org,Auditor,"))).toBe(true);
    expect(platform.some((l) => l.includes(orgId))).toBe(false);
  });

  test("follows the tab: one part of the record when asked for one", async () => {
    const system = await collect(auditCsvPages({ orgId, source: "system" }));
    expect(system.some((l) => l.includes("Branch created"))).toBe(true);
    expect(system.some((l) => l.includes("Job history"))).toBe(false);

    const job = await collect(auditCsvPages({ orgId, source: "job" }));
    expect(job.some((l) => l.includes("Note added"))).toBe(true);
    expect(job.some((l) => l.includes("Branch created"))).toBe(false);
  });

  test("a removed user's email and phone are not written out", async () => {
    await recordAudit({
      orgId, actorUserId: userId, entityType: "User", entityId: `gone_${stamp}`, action: "USER_DELETED",
      summary: "User Gone Person deleted (no history)",
      before: { name: "Gone Person", email: "gone.person@example.test", phone: "+256 700 123456", role: "FRONT_DESK" },
    });
    await recordAudit({
      orgId, actorUserId: userId, entityType: "User", entityId: `kept_${stamp}`, action: "USER_DETAILS_UPDATED",
      summary: "Changed kept.person@example.test, 0700123456",
      before: { name: "Kept Person", email: "kept.person@example.test", role: "FRONT_DESK" },
      after: { name: "Kept Person", contact: "reach me on kept.person@example.test or 0700 123 456", role: "MANAGER" },
    });

    const lines = await collect(auditCsvPages({ orgId, source: "system" }));
    const all = lines.join("\n");
    expect(all).not.toContain("example.test");
    expect(all).not.toContain("700 123456");
    expect(all).not.toContain("0700123456");
    expect(all).not.toContain("0700 123 456");

    // The removal keeps the name and nothing else of what the account was.
    const removal = lines.find((l) => l.includes("User deleted"));
    expect(removal).toContain("Name: Gone Person");
    expect(removal).not.toContain("Role");
    // Any other account row keeps what is not a contact detail.
    const update = lines.find((l) => l.includes("User details updated"));
    expect(update).toContain("Role: Front desk");
    expect(update).toContain("Role: Manager");
  });

  test("the record number is the one a person knows, and before and after read as words", async () => {
    await recordAudit({
      orgId, actorUserId: userId, entityType: "Invoice", entityId: "cmabcdefghijklmnopqrstuvwx", action: "INVOICE_VOIDED",
      before: { invoiceNumber: "INV-2026-0042", status: "ISSUED", totalAmount: 50000 },
      after: { status: "VOID", lines: [{ description: "Screen" }] },
    });
    const lines = await collect(auditCsvPages({ orgId, action: "INVOICE_VOIDED" }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(",Invoice voided,Invoice,INV-2026-0042,");
    expect(lines[0]).toContain("Invoice number: INV-2026-0042; Status: Issued; Total amount: 50000");
    expect(lines[0]).toContain("Status: VOID; Lines: (Description: Screen)");
    expect(lines[0]).not.toContain("cmabcdefghijklmnopqrstuvwx");
    expect(lines[0]).not.toContain("{");
  });

  test("dates, times and ids are not mistaken for phone numbers", () => {
    expect(withoutContactDetails("on 2026-12-03 14:05, id cmb1234567890123456789012")).toBe("on 2026-12-03 14:05, id cmb1234567890123456789012");
    expect(withoutContactDetails("2026-12-03T10:00:00.000Z")).toBe("2026-12-03T10:00:00.000Z");
    expect(withoutContactDetails("call +256700123456 or a@b.co")).toBe("call [phone removed] or [email removed]");
    expect(readableRecord(JSON.stringify({ createdAt: "2026-12-03T10:00:00.000Z" }), { redact: true })).toBe("Created at: 2026-12-03T10:00:00.000Z");
    expect(readableRecord(null)).toBe("");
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

  test("the route streams the same file shape as the other downloads, and the page asks for the tab on screen", () => {
    const route = readFileSync("app/api/audit/export/route.ts", "utf8");
    expect(route).toContain("\\uFEFF");
    expect(route).toContain("new ReadableStream");
    expect(route).toContain('withBusiness: scope === "platform"');
    // Access is unchanged: an organisation's admin gets their own organisation.
    expect(route).toContain('if (user.role !== "ADMIN" || !user.orgId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });');
    expect(route).toContain("orgId = user.orgId;");
    const page = readFileSync("app/(app)/settings/audit/page.tsx", "utf8");
    expect(page).toContain("new URLSearchParams({ source, ...(action ? { action } : {}) })");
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
