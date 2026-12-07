import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { prisma } from "@/lib/prisma";
import { deleteUserAccount, removedEmail } from "@/lib/users/delete-user";
import { mainBranch } from "./helpers";

const stamp = Date.now();
const orgId = `org_del_${stamp}`;
const otherOrgId = `org_del_other_${stamp}`;
const ids: string[] = [];

async function makeUser(tag: string, org = orgId) {
  const id = `user_del_${tag}_${stamp}`;
  ids.push(id);
  await prisma.user.create({
    data: { id, name: `Del ${tag}`, email: `del-${tag}-${stamp}@example.test`, phone: "0700000000", orgId: org, role: "OPS" },
  });
  await prisma.account.create({ data: { userId: id, accountId: id, providerId: "credential", password: "hash" } });
  await prisma.session.create({ data: { userId: id, token: `tok_${tag}_${stamp}`, expiresAt: new Date(Date.now() + 3600_000) } });
  return id;
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Del Org", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Del Other", slug: otherOrgId } });
});

afterAll(async () => {
  const orgs = [orgId, otherOrgId];
  await prisma.lead.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: orgs } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
  await prisma.$disconnect();
});

describe("deleting a staff account", () => {
  test("an account that never did any work is removed outright", async () => {
    const id = await makeUser("fresh");
    const result = await deleteUserAccount(prisma, { orgId, targetId: id });
    expect(result).toMatchObject({ status: "DELETED", name: "Del fresh", keptForHistory: false });
    expect(await prisma.user.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.account.count({ where: { userId: id } })).toBe(0);
  });

  test("an account with history loses its sign-in and contact details and keeps its name", async () => {
    const id = await makeUser("worked");
    await prisma.systemAuditEvent.create({ data: { orgId, actorUserId: id, entityType: "Job", entityId: "j1", action: "JOB_CREATED" } });

    const result = await deleteUserAccount(prisma, { orgId, targetId: id });
    expect(result).toMatchObject({ status: "DELETED", keptForHistory: true, history: ["activity records"] });

    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(row.name).toBe("Del worked");
    expect(row.email).toBe(removedEmail(id));
    expect(row.phone).toBeNull();
    expect(row.isActive).toBe(false);
    expect(row.deletedAt).toBeInstanceOf(Date);
    // Nothing left to sign in with.
    expect(await prisma.account.count({ where: { userId: id } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
    // What they did still names them.
    expect(await prisma.systemAuditEvent.count({ where: { orgId, actorUserId: id } })).toBe(1);
  });

  test("the old email can be used for a new account afterwards", async () => {
    const email = `del-worked-${stamp}@example.test`;
    const id = `user_del_again_${stamp}`;
    ids.push(id);
    await prisma.user.create({ data: { id, name: "Del again", email, orgId } });
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).id).toBe(id);
  });

  test("an account already deleted is not found a second time", async () => {
    const id = `user_del_worked_${stamp}`;
    expect((await deleteUserAccount(prisma, { orgId, targetId: id })).status).toBe("NOT_FOUND");
  });

  test("another business cannot delete the account", async () => {
    const id = await makeUser("theirs");
    expect((await deleteUserAccount(prisma, { orgId: otherOrgId, targetId: id })).status).toBe("NOT_FOUND");
    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).toBeNull();
    expect(await prisma.account.count({ where: { userId: id } })).toBe(1);
  });

  test("an active account with open work waits until that work is handed over", async () => {
    const id = await makeUser("busy");
    await prisma.lead.create({ data: { orgId, branchId: await mainBranch(prisma, orgId), fullName: "Open Lead", phone: "0700000001", assignedToId: id, createdById: id } });

    const refused = await deleteUserAccount(prisma, { orgId, targetId: id });
    expect(refused.status).toBe("OPEN_WORK");
    if (refused.status === "OPEN_WORK") expect(refused.message).toContain("1 lead");
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).deletedAt).toBeNull();
    expect(await prisma.account.count({ where: { userId: id } })).toBe(1);

    // Archived (the step that asks who takes the work), then deleted.
    await prisma.user.update({ where: { id }, data: { isActive: false } });
    expect((await deleteUserAccount(prisma, { orgId, targetId: id })).status).toBe("DELETED");
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
  });
});
