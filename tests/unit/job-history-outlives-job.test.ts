import { afterAll, describe, expect, test } from "bun:test";

import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

/**
 * A job's history is kept when the job is deleted. The source-scan guard in
 * audit-append-only.test.ts cannot see a foreign key that cascades, so this
 * one deletes a real job and looks.
 */
const orgId = `org_hist_${Date.now()}`;

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.user.deleteMany({ where: { id: `${orgId}_u` } });
  await prisma.$disconnect();
});

describe("job history", () => {
  test("survives deleting the job, and still names it", async () => {
    await prisma.organization.create({ data: { id: orgId, name: "History Org", slug: orgId } });
    const user = await prisma.user.create({ data: { id: `${orgId}_u`, name: "A", email: `${orgId}@example.test`, orgId, role: "ADMIN" } });
    const client = await prisma.client.create({ data: { orgId, fullName: "C", phone: `07${Date.now()}`.slice(0, 12) } });
    const job = await prisma.job.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), jobNumber: `H-${Date.now()}`, clientId: client.id, deviceType: "TABLET", brand: "B", model: "M", issueDescription: "x", createdById: user.id },
    });
    await prisma.auditLog.create({ data: { orgId, jobId: job.id, userId: user.id, action: "CREATED" } });

    await prisma.job.delete({ where: { id: job.id } });

    const rows = await prisma.auditLog.findMany({ where: { orgId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].jobId).toBeNull();
    expect(rows[0].jobNumber).toBe(job.jobNumber);
  });

  // Owner 2026-12-08: deleting a workspace keeps its audit history
  // (tests/unit/workspace-delete-keeps-audit.test.ts).
  test("outlives the workspace when the whole organisation is removed", async () => {
    await prisma.organization.delete({ where: { id: orgId } });
    expect(await prisma.auditLog.count({ where: { orgId } })).toBe(1);
  });
});
