import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { branchForNewRecord, branchLimit, ensureMainBranch, mainBranchIdFor } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgId = `org_br_${stamp}`;
const otherOrgId = `org_br_other_${stamp}`;
const emptyOrgId = `org_br_empty_${stamp}`;
const mainId = `br_main_${stamp}`;
const cityId = `br_city_${stamp}`;
const theirsId = `br_theirs_${stamp}`;

beforeAll(async () => {
  for (const id of [orgId, otherOrgId, emptyOrgId]) {
    await prisma.organization.create({ data: { id, name: `Branch ${id}`, slug: id } });
  }
  await prisma.branch.create({ data: { id: mainId, orgId, name: "Main", isDefault: true } });
  await prisma.branch.create({ data: { id: cityId, orgId, name: "City" } });
  await prisma.branch.create({ data: { id: theirsId, orgId: otherOrgId, name: "Theirs", isDefault: true } });
});

afterAll(async () => {
  const orgs = [orgId, otherOrgId, emptyOrgId];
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
});
