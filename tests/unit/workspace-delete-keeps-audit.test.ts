/**
 * Deleting a workspace removes its records and accounts and keeps its audit
 * history, with names kept as text (owner 2026-12-08, review finding 46).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { purgeOrganisation } from "@/lib/workspace/purge";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(teardownTestDb);

test("the workspace goes and its audit history stays, names and all", async () => {
  const orgId = (await createOrg(db, "purge-keeps-audit")).id;
  const admin = await createUser(db, orgId, { role: "ADMIN" });
  const tech = await createUser(db, orgId, { role: "TECHNICIAN_INTERNAL" });
  await db.user.update({ where: { id: admin.id }, data: { name: "Grace Admin" } });
  await db.user.update({ where: { id: tech.id }, data: { name: "Tom Tech" } });
  const job = await createTestJob(db, orgId, admin.id);
  if (!job) throw new Error("no job");

  const log = await db.auditLog.create({ data: { orgId, userId: admin.id, jobId: job.id, action: "STATUS_CHANGE", detail: "Received to Diagnosing" } });
  const access = await db.userAccessAudit.create({ data: { targetUserId: tech.id, actorUserId: admin.id, action: "ROLE_CHANGED" } });
  // Stamped on the way in.
  expect((await db.auditLog.findUniqueOrThrow({ where: { id: log.id } })).userName).toBe("Grace Admin");
  expect(await db.userAccessAudit.findUniqueOrThrow({ where: { id: access.id } })).toMatchObject({
    orgId, targetUserName: "Tom Tech", actorUserName: "Grace Admin",
  });

  await db.organization.update({ where: { id: orgId }, data: { isActive: false, deletionRequestedAt: new Date() } });
  await purgeOrganisation(orgId);

  expect(await db.organization.findUnique({ where: { id: orgId } })).toBeNull();
  expect(await db.user.count({ where: { orgId } })).toBe(0);
  expect(await db.job.count({ where: { orgId } })).toBe(0);

  expect(await db.auditLog.findUniqueOrThrow({ where: { id: log.id } })).toMatchObject({
    orgId, userId: null, userName: "Grace Admin", jobId: null, jobNumber: job.jobNumber, action: "STATUS_CHANGE",
  });
  expect(await db.userAccessAudit.findUniqueOrThrow({ where: { id: access.id } })).toMatchObject({
    orgId, targetUserId: null, actorUserId: null, targetUserName: "Tom Tech", actorUserName: "Grace Admin",
  });
});
