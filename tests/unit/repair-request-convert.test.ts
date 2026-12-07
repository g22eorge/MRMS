import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { prisma } from "@/lib/prisma";
import { convertRepairRequest } from "@/lib/repair-requests/convert";
import { mainBranch } from "./helpers";

const stamp = Date.now();
const orgId = `org_rr_${stamp}`;
const userId = `${orgId}_u`;
const phone = `0770${String(stamp).slice(-6)}`;

async function request(name: string) {
  return prisma.repairRequest.create({
    data: {
      orgId, branchId: await mainBranch(prisma, orgId), requestNumber: `RR-${stamp}-${Math.random().toString(36).slice(2, 8)}`,
      customerName: name, phone, deviceType: "TABLET", brand: "B", problemDescription: "x", handoverMethod: "SELF_DROPOFF",
    },
  });
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "RR Org", slug: orgId } });
  await prisma.user.create({ data: { id: userId, name: "Staff", email: `${orgId}@example.test`, orgId, role: "ADMIN" } });
  await prisma.client.create({ data: { orgId, fullName: "Known Customer", phone, email: "known@example.test" } });
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("convertRepairRequest", () => {
  test("a request never rewrites the client the shop already has", async () => {
    const req = await request("Somebody Else");
    const result = await convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId });
    expect(result.status).toBe("CONVERTED");

    const client = await prisma.client.findUnique({ where: { phone_orgId: { orgId, phone } } });
    expect(client?.fullName).toBe("Known Customer");
    expect(client?.email).toBe("known@example.test");

    const log = await prisma.auditLog.findFirst({ where: { orgId, action: "JOB_CREATED" }, orderBy: { createdAt: "desc" } });
    expect(log?.detail).toContain("Somebody Else");
  });

  test("two presses at once make one job", async () => {
    const req = await request("Known Customer");
    const results = await Promise.all([
      convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId }),
      convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["ALREADY_CONVERTED", "CONVERTED"]);
    const after = await prisma.repairRequest.findUnique({ where: { id: req.id } });
    expect(await prisma.job.count({ where: { orgId, id: after!.linkedJobId! } })).toBe(1);
    expect(await prisma.job.count({ where: { orgId } })).toBe(2);
  });

  test("another organisation's request is not found", async () => {
    const req = await request("Known Customer");
    const result = await convertRepairRequest({ orgId: "org_other", requestId: req.id, actorUserId: userId });
    expect(result.status).toBe("NOT_FOUND");
  });
});
