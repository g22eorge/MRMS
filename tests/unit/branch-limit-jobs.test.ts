/**
 * The branch limit on jobs and service (ADR-012).
 *
 * A staff member with a branch sees only that branch's jobs, visits,
 * complaints, repair requests and warranty claims; an administrator and staff
 * with no branch see every branch. Two kinds of check: the Jobs list's shared
 * filter (lib/jobs/list-where, which the page and its download both call) is
 * run against a real database, and the source of every page, action and route
 * in the area is read so a new job query cannot skip the limit unnoticed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { jobListWhere } from "@/lib/jobs/list-where";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { prisma } from "@/lib/prisma";

const stamp = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
const orgId = `org_bljobs_${stamp}`;
const mainId = `br_bljobs_main_${stamp}`;
const cityId = `br_bljobs_city_${stamp}`;
const ids = { limited: "", admin: "", free: "", client: "", mainJob: "", cityJob: "" };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: `Branch jobs ${stamp}`, slug: orgId } });
  await prisma.branch.create({ data: { id: mainId, orgId, name: "Main", isDefault: true } });
  await prisma.branch.create({ data: { id: cityId, orgId, name: "City" } });
  const user = (role: string, branchId: string | null) =>
    prisma.user.create({
      data: { name: `${role} ${stamp}`, email: `bl-${role.toLowerCase()}-${branchId ?? "none"}-${stamp}@test.local`, orgId, role, branchId } as never,
      select: { id: true },
    });
  ids.limited = (await user("OPS", cityId)).id;
  ids.admin = (await user("ADMIN", cityId)).id;
  ids.free = (await user("FRONT_DESK", null)).id;
  ids.client = (await prisma.client.create({ data: { orgId, fullName: `Branch client ${stamp}`, phone: `+2567${stamp.slice(-8)}` } })).id;
  const job = (branchId: string, suffix: string) =>
    prisma.job.create({
      data: {
        orgId, branchId, jobNumber: `BLJ-${stamp}-${suffix}`, clientId: ids.client, deviceType: "PHONE_ANDROID",
        brand: "Tecno", model: "Spark", issueDescription: "Screen cracked", createdById: ids.admin, status: "RECEIVED",
      } as never,
      select: { id: true },
    });
  ids.mainJob = (await job(mainId, "MAIN")).id;
  ids.cityJob = (await job(cityId, "CITY")).id;
});

afterAll(async () => {
  await prisma.job.deleteMany({ where: { orgId } });
  await prisma.client.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

async function listedJobIds(user: { id: string; role: string; branchId?: string | null }) {
  const { where } = await jobListWhere(prisma, {
    orgId,
    user: { ...user, permissions: [] },
    filters: {},
  });
  const rows = await prisma.job.findMany({ where, select: { id: true } });
  return rows.map((row) => row.id).sort();
}

describe("the Jobs list's shared filter", () => {
  test("someone limited to a branch gets that branch's jobs only", async () => {
    expect(await listedJobIds({ id: ids.limited, role: "OPS", branchId: cityId })).toEqual([ids.cityJob]);
  });

  test("an administrator gets every branch, whatever branch is on their account", async () => {
    expect(await listedJobIds({ id: ids.admin, role: "ADMIN", branchId: cityId })).toEqual([ids.mainJob, ids.cityJob].sort());
  });

  test("staff with no branch get every branch, as before", async () => {
    expect(await listedJobIds({ id: ids.free, role: "FRONT_DESK", branchId: null })).toEqual([ids.mainJob, ids.cityJob].sort());
  });

  test("a caller that leaves the branch out still gets the limit, read from the person's account", async () => {
    // The spreadsheet download passes { id, role, permissions } only.
    expect(await listedJobIds({ id: ids.limited, role: "OPS" })).toEqual([ids.cityJob]);
    expect(await listedJobIds({ id: ids.free, role: "FRONT_DESK" })).toEqual([ids.mainJob, ids.cityJob].sort());
  });

  test("the counts the page makes from roleScopeFilter cover the same branch", async () => {
    const { roleScopeFilter } = await jobListWhere(prisma, {
      orgId,
      user: { id: ids.limited, role: "OPS", permissions: [], branchId: cityId },
      filters: {},
    });
    expect(await prisma.job.count({ where: { orgId, ...roleScopeFilter } })).toBe(1);
  });
});

describe("one job, opened by id", () => {
  test("a job of another branch is not there for someone limited to a branch", async () => {
    const limited = { role: "OPS", branchId: cityId };
    expect(await jobIsVisibleTo(prisma, limited, orgId, ids.cityJob)).toBe(true);
    expect(await jobIsVisibleTo(prisma, limited, orgId, ids.mainJob)).toBe(false);
  });

  test("an administrator and staff with no branch open either", async () => {
    for (const user of [{ role: "ADMIN", branchId: cityId }, { role: "FRONT_DESK", branchId: null }]) {
      expect(await jobIsVisibleTo(prisma, user, orgId, ids.cityJob)).toBe(true);
      expect(await jobIsVisibleTo(prisma, user, orgId, ids.mainJob)).toBe(true);
    }
  });

  test("a job of another business is never there", async () => {
    expect(await jobIsVisibleTo(prisma, { role: "ADMIN" }, `${orgId}_other`, ids.cityJob)).toBe(false);
  });
});

// ── Source scan ─────────────────────────────────────────────────────────────

const AREA = [
  "app/(app)/jobs",
  "app/(app)/intake",
  "app/(app)/technicians",
  "app/(app)/field",
  "app/(app)/complaints",
  "app/(app)/warranty",
  "app/(app)/service",
  "app/(app)/clients/[id]",
  "app/api/jobs",
  "lib/jobs",
  "components/jobs",
];

/**
 * Files that read jobs by id or list them without the branch rule, and why
 * that is right. Keep it short: a new entry needs a reason a reviewer accepts.
 */
const ALLOWED: Record<string, string> = {
  "lib/jobs/transition.ts":
    "Re-reads and updates a job the calling action has already loaded through its branch-checked lookup.",
  "lib/jobs/overdue-alerts.ts":
    "Scheduled check with no signed-in person: reads the whole business, then gives each recipient only their branch's jobs through branchLimit.",
  "lib/jobs/overdue.ts":
    "Reads only inside the scope its caller passes, which carries orgId, the role limit and the branch limit.",
  "app/(app)/field/visit-completion.ts":
    "Runs only after recordSignoff/updateVisitStatus loaded the visit through a branch-checked lookup.",
  "app/(app)/jobs/new/actions.ts":
    "Job number uniqueness and the open-job-per-serial guard must see the whole business, or two branches could book the same device twice.",
};

const JOB_READ = /\.(job|fieldVisit|complaint|repairRequest|warrantyClaim)\.(findMany|findFirst|findUnique|count|aggregate|groupBy)\(/;
// resolveBranchView applies branchWhere for a list that also takes ?branch=.
const USES_RULE = /branchWhere\(|canSeeBranch\(|jobListWhere\(|jobIsVisibleTo\(|resolveBranchView\(/;

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

describe("every job and service read in the area, as written", () => {
  const files = AREA.flatMap(filesUnder);

  test("the scan finds the area's files", () => {
    expect(files).toContain("lib/jobs/list-where.ts");
    expect(files).toContain("app/(app)/jobs/[id]/actions.ts");
  });

  for (const file of files) {
    const source = readFileSync(file, "utf8");
    if (!JOB_READ.test(source)) continue;
    test(`${file} applies the branch rule, or is allowed not to`, () => {
      if (ALLOWED[file]) {
        expect(ALLOWED[file].length).toBeGreaterThan(20);
        return;
      }
      expect(source).toMatch(USES_RULE);
    });
  }

  test("every allow-list entry is still a file that reads jobs", () => {
    for (const file of Object.keys(ALLOWED)) {
      expect(JOB_READ.test(readFileSync(file, "utf8"))).toBe(true);
    }
  });

  test("the shared list filter puts the branch on the role scope, so the list and its counts agree", () => {
    const source = readFileSync("lib/jobs/list-where.ts", "utf8");
    const scope = source.slice(source.indexOf("const roleScopeFilter"));
    expect(scope.indexOf("listBranchWhere(")).toBeGreaterThan(-1);
    expect(scope.indexOf("listBranchWhere(")).toBeLessThan(scope.indexOf("};"));
  });

  test("the job PDFs refuse a job of another branch before generating anything", () => {
    for (const route of ["invoice", "quotation", "job-card", "assessment-pdf"]) {
      const source = readFileSync(`app/api/jobs/[id]/${route}/route.ts`, "utf8");
      const check = source.indexOf("jobIsVisibleTo(prisma, user, orgId, id)");
      expect(check).toBeGreaterThan(-1);
      for (const generate of ["issueJobInvoiceForDocument(", "issueJobQuotation(", "generateJobCardBuffer(", "generateAssessmentBuffer("]) {
        const at = source.indexOf(generate, source.indexOf("export async function GET"));
        if (at > -1) expect(check).toBeLessThan(at);
      }
    }
  });

  test("job actions that hand the job id to a shared helper check the branch first", () => {
    const source = readFileSync("app/(app)/jobs/[id]/actions.ts", "utf8");
    for (const name of [
      "sendQuotationViaWhatsAppAction", "issueJobInvoiceAction", "sendInvoiceViaWhatsAppAction",
      "sendJobCardViaWhatsAppAction", "sendAssessmentViaWhatsAppAction", "sendQuotationViaEmailAction",
      "sendInvoiceViaEmailAction", "sendJobCardViaEmailAction", "sendAssessmentViaEmailAction",
    ]) {
      const start = source.indexOf(`export async function ${name}(`);
      const end = source.indexOf("\nexport async function ", start + 1);
      const body = source.slice(start, end < 0 ? undefined : end);
      expect(body).toContain("jobIsVisibleTo(prisma, user, orgId, jobId)");
    }
  });
});
