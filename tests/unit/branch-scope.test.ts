import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { branchChoiceFor, branchForNewRecord, branchLimit, branchWhere, canSeeBranch, ensureMainBranch, mainBranchIdFor } from "@/lib/branches/scope";
import { transferVisibleWhere } from "@/lib/inventory/transfer-access";
import { jobListWhere } from "@/lib/jobs/list-where";
import { keepBranchLink } from "@/lib/reports/branch-view";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgId = `org_br_${stamp}`;
const otherOrgId = `org_br_other_${stamp}`;
const emptyOrgId = `org_br_empty_${stamp}`;
const busyOrgId = `org_br_busy_${stamp}`;
const mainId = `br_main_${stamp}`;
const cityId = `br_city_${stamp}`;
const theirsId = `br_theirs_${stamp}`;

beforeAll(async () => {
  for (const id of [orgId, otherOrgId, emptyOrgId, busyOrgId]) {
    await prisma.organization.create({ data: { id, name: `Branch ${id}`, slug: id } });
  }
  await prisma.branch.create({ data: { id: mainId, orgId, name: "Main", isDefault: true } });
  await prisma.branch.create({ data: { id: cityId, orgId, name: "City" } });
  await prisma.branch.create({ data: { id: theirsId, orgId: otherOrgId, name: "Theirs", isDefault: true } });
});

afterAll(async () => {
  const orgs = [orgId, otherOrgId, emptyOrgId, busyOrgId];
  await prisma.stockLocation.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.branch.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
  await prisma.$disconnect();
});

describe("the branch a new record goes on", () => {
  test("someone with a branch makes records for that branch", async () => {
    expect(await branchForNewRecord(prisma, orgId, { branchId: cityId })).toBe(cityId);
  });

  test("someone with no branch makes records for the main branch", async () => {
    expect(await branchForNewRecord(prisma, orgId, { branchId: null })).toBe(mainId);
    expect(await branchForNewRecord(prisma, orgId, null)).toBe(mainId);
  });

  test("a record made from another follows its source, whoever makes it", async () => {
    expect(await branchForNewRecord(prisma, orgId, { branchId: mainId }, cityId)).toBe(cityId);
    expect(await branchForNewRecord(prisma, orgId, { branchId: cityId }, null)).toBe(cityId);
  });

  test("a branch of another business is never used", async () => {
    expect(await branchForNewRecord(prisma, orgId, { branchId: theirsId })).toBe(mainId);
    expect(await branchForNewRecord(prisma, orgId, { branchId: cityId }, theirsId)).toBe(cityId);
  });
});

describe("the main branch", () => {
  test("a business with none gets exactly one, however often it is asked for", async () => {
    const [first, second] = await Promise.all([ensureMainBranch(prisma, emptyOrgId), ensureMainBranch(prisma, emptyOrgId)]);
    expect(first).toBe(mainBranchIdFor(emptyOrgId));
    expect(second).toBe(first);
    expect(await prisma.branch.count({ where: { orgId: emptyOrgId } })).toBe(1);
    expect((await prisma.branch.findUniqueOrThrow({ where: { id: first } })).isDefault).toBe(true);
  });

  test("a new business's first records, arriving all at once, all get its one main branch", async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, () => ensureMainBranch(prisma, busyOrgId)));
    expect(new Set(ids)).toEqual(new Set([mainBranchIdFor(busyOrgId)]));
    expect(await prisma.branch.count({ where: { orgId: busyOrgId } })).toBe(1);
  });

  test("a business with branches but no main one has its oldest made main", async () => {
    await prisma.branch.update({ where: { id: mainId }, data: { isDefault: false } });
    expect(await ensureMainBranch(prisma, orgId)).toBe(mainId);
    expect(await prisma.branch.count({ where: { orgId, isDefault: true } })).toBe(1);
  });
});

describe("who is limited to a branch", () => {
  test("staff with a branch are limited to it", () => {
    expect(branchLimit({ role: "OPS", branchId: cityId })).toBe(cityId);
    expect(branchLimit({ role: "TECHNICIAN_EXTERNAL", branchId: cityId })).toBe(cityId);
  });

  test("administrators and staff with no branch see every branch", () => {
    expect(branchLimit({ role: "ADMIN", branchId: cityId })).toBeNull();
    expect(branchLimit({ role: "OPS", branchId: null })).toBeNull();
    expect(branchLimit({ role: "OPS" })).toBeNull();
  });

  test("the condition for a list is the person's branch, or nothing", () => {
    expect(branchWhere({ role: "OPS", branchId: cityId })).toEqual({ branchId: cityId });
    expect(branchWhere({ role: "OPS", branchId: null })).toEqual({});
    expect(branchWhere({ role: "ADMIN", branchId: cityId })).toEqual({});
  });

  test("a picked branch narrows someone who sees everything and never widens a limit", () => {
    expect(branchWhere({ role: "ADMIN", branchId: null }, mainId)).toEqual({ branchId: mainId });
    expect(branchWhere({ role: "OPS", branchId: null }, mainId)).toEqual({ branchId: mainId });
    expect(branchWhere({ role: "OPS", branchId: cityId }, mainId)).toEqual({ branchId: cityId });
    expect(branchWhere({ role: "ADMIN" }, "  ")).toEqual({});
  });

  test("a record on another branch cannot be opened by someone limited", () => {
    expect(canSeeBranch({ role: "OPS", branchId: cityId }, cityId)).toBe(true);
    expect(canSeeBranch({ role: "OPS", branchId: cityId }, mainId)).toBe(false);
    expect(canSeeBranch({ role: "OPS", branchId: cityId }, null)).toBe(false);
    expect(canSeeBranch({ role: "ADMIN", branchId: cityId }, mainId)).toBe(true);
    expect(canSeeBranch({ role: "OPS", branchId: null }, mainId)).toBe(true);
  });
});

describe("the branch a form may choose", () => {
  test("someone limited to a branch always gets their own", () => {
    expect(branchChoiceFor({ role: "OPS", branchId: cityId }, mainId)).toBe(cityId);
    expect(branchChoiceFor({ role: "OPS", branchId: cityId }, "")).toBe(cityId);
  });

  test("anyone else gets what they chose, or none", () => {
    expect(branchChoiceFor({ role: "ADMIN", branchId: cityId }, mainId)).toBe(mainId);
    expect(branchChoiceFor({ role: "OPS", branchId: null }, " ")).toBeNull();
  });
});

describe("stock transfers between branches", () => {
  test("the branch the stock goes to sees the transfer as well as the one that sends it", async () => {
    const cityShelf = `loc_city_${stamp}`;
    await prisma.stockLocation.create({ data: { id: cityShelf, orgId, name: "City shelf", branchId: cityId } });
    await prisma.stockLocation.create({ data: { id: `loc_main_${stamp}`, orgId, name: "Main shelf", branchId: mainId } });

    expect(await transferVisibleWhere(prisma, orgId, { role: "ADMIN", branchId: cityId })).toEqual({});
    expect(await transferVisibleWhere(prisma, orgId, { role: "OPS", branchId: null })).toEqual({});
    expect(await transferVisibleWhere(prisma, orgId, { role: "OPS", branchId: cityId })).toEqual({
      OR: [{ branchId: cityId }, { toLocationId: { in: [cityShelf] } }],
    });
  });
});

describe("the Jobs list and the branch picked on the Dashboard", () => {
  const admin = { id: "u_admin", role: "ADMIN", permissions: [], branchId: null };
  const limited = { id: "u_ops", role: "OPS", permissions: [], branchId: cityId };

  test("someone who sees every branch can narrow the list to one", async () => {
    const { roleScopeFilter } = await jobListWhere(prisma, { orgId, user: admin, filters: { branch: mainId } });
    expect(roleScopeFilter).toEqual({ branchId: mainId });
  });

  test("with no branch picked the list covers every branch", async () => {
    const { roleScopeFilter } = await jobListWhere(prisma, { orgId, user: admin, filters: {} });
    expect(roleScopeFilter).toEqual({});
  });

  test("a picked branch never widens someone limited to theirs", async () => {
    const { roleScopeFilter } = await jobListWhere(prisma, { orgId, user: limited, filters: { branch: mainId } });
    expect(roleScopeFilter).toEqual({ branchId: cityId });
  });

  test("dashboard links to Jobs and Reports keep the branch; others do not", () => {
    expect(keepBranchLink("/jobs", { branchId: mainId })).toBe(`/jobs?branch=${mainId}`);
    expect(keepBranchLink("/jobs?need=stuck", { branchId: mainId })).toBe(`/jobs?need=stuck&branch=${mainId}`);
    expect(keepBranchLink("/reports", { branchId: mainId })).toBe(`/reports?branch=${mainId}`);
    expect(keepBranchLink("/jobs/new", { branchId: mainId })).toBe("/jobs/new");
    expect(keepBranchLink("/documents/invoices?status=ISSUED", { branchId: mainId })).toBe(`/documents/invoices?status=ISSUED&branch=${mainId}`);
    expect(keepBranchLink("/settings/branches", { branchId: mainId })).toBe("/settings/branches");
    expect(keepBranchLink("/jobs?status=COMPLETED", {})).toBe("/jobs?status=COMPLETED");
  });
});
