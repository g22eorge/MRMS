import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { redeemInvite } from "@/lib/invite-redeem";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const orgId = `org_inv_${stamp}`;
const adminId = `${orgId}_admin`;
const future = new Date(Date.now() + 86_400_000);

async function invite(email: string) {
  const row = await prisma.userInvite.create({
    data: { email, orgId, invitedById: adminId, expiresAt: future, role: "OPS" },
  });
  return row.token;
}

beforeAll(async () => {
  // STARTER: two active users.
  await prisma.organization.create({ data: { id: orgId, name: "Invite Org", slug: orgId, plan: "STARTER" } });
  await prisma.user.create({ data: { id: adminId, name: "Admin", email: `admin-${stamp}@example.test`, orgId, role: "ADMIN" } });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@example.test` } } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

describe("redeemInvite", () => {
  test("an address with an account is not attached on the strength of the link", async () => {
    const email = `squat-${stamp}@example.test`;
    const squatter = await prisma.user.create({ data: { name: "Someone", email, role: "OPS" } });
    const token = await invite(email);

    const result = await redeemInvite({ token, name: "Real Person", password: "a-new-password" });
    expect(result.status).toBe("SIGN_IN_FIRST");
    expect((await prisma.user.findUnique({ where: { id: squatter.id } }))?.orgId).toBeNull();
    expect((await prisma.userInvite.findUnique({ where: { token } }))?.usedAt).toBeNull();
    await prisma.user.delete({ where: { id: squatter.id } });
  });

  test("a new address becomes a member, once", async () => {
    const token = await invite(`new-${stamp}@example.test`);
    const [first, second] = await Promise.all([
      redeemInvite({ token, name: "New Person", password: "a-new-password" }),
      redeemInvite({ token, name: "New Person", password: "a-new-password" }),
    ].map((p) => p.catch(() => ({ status: "USED" as const }))));
    expect([first.status, second.status].sort()).toEqual(["REDEEMED", "USED"]);
    expect(await prisma.user.count({ where: { orgId } })).toBe(2);
  });

  test("an invite cannot take the plan past its seats", async () => {
    const token = await invite(`third-${stamp}@example.test`);
    const result = await redeemInvite({ token, name: "Third Person", password: "a-new-password" });
    expect(result.status).toBe("NO_SEAT");
    expect(await prisma.user.count({ where: { orgId } })).toBe(2);
  });

  test("an expired invite is refused", async () => {
    const token = await invite(`late-${stamp}@example.test`);
    const result = await redeemInvite({ token, name: "Late", password: "a-new-password", now: new Date(Date.now() + 2 * 86_400_000) });
    expect(result.status).toBe("EXPIRED");
  });
});
