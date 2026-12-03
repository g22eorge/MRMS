import { afterAll, describe, expect, test } from "bun:test";

import { prisma } from "@/lib/prisma";
import { loadSessionUser } from "@/lib/session";

const stamp = Date.now();
const orgId = `org_grp_${stamp}`;
const otherOrgId = `org_grp_other_${stamp}`;
const userId = `${orgId}_u`;

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await prisma.$disconnect();
});

describe("a member's permissions", () => {
  test("are their own plus their groups', within their organisation only", async () => {
    await prisma.organization.createMany({
      data: [
        { id: orgId, name: "Group Org", slug: orgId },
        { id: otherOrgId, name: "Other Org", slug: otherOrgId },
      ],
    });
    await prisma.user.create({ data: { id: userId, name: "Member", email: `${orgId}@example.test`, orgId, role: "OPS" } });
    await prisma.userPermission.create({ data: { userId, permission: "OWN_GRANT" } });
    await prisma.userGroup.create({
      data: {
        orgId, name: "Cashiers",
        members: { create: { userId } },
        permissions: { create: [{ permission: "GROUP_GRANT" }, { permission: "OWN_GRANT" }] },
      },
    });
    // A membership left behind in another organisation's group grants nothing.
    await prisma.userGroup.create({
      data: { orgId: otherOrgId, name: "Elsewhere", members: { create: { userId } }, permissions: { create: { permission: "FOREIGN_GRANT" } } },
    });

    const user = await loadSessionUser(userId);
    expect(user?.permissions.sort()).toEqual(["GROUP_GRANT", "OWN_GRANT"]);
  });
});
