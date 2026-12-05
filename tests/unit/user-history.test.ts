import { Prisma } from "@prisma/client";
import { expect, test } from "bun:test";

import { describeOpenWork, openWorkTotal } from "@/lib/users/handover";
import { GOES_WITH_ACCOUNT, UNDECLARED_LINKS, declaredUserLinks, historyLinks, historyMessage, plainName } from "@/lib/users/user-history";

const key = (link: { model: string; column: string }) => `${link.model}.${link.column}`;

test("work a user did counts as history, their own sign-in rows do not", () => {
  const history = historyLinks().map(key);
  for (const done of ["Job.createdById", "Job.assignedToId", "Payment.createdById", "AuditLog.userId", "SystemAuditEvent.actorUserId", "UserAccessAudit.actorUserId", "JobStatusHistory.changedById"]) {
    expect(history).toContain(done);
  }
  for (const own of ["Session.userId", "Account.userId", "UserAccessAudit.targetUserId", "Notification.userId"]) {
    expect(history).not.toContain(own);
  }
});

test("every row removed with an account is a real link to a user", () => {
  const declared = new Set(declaredUserLinks().map(key));
  for (const own of GOES_WITH_ACCOUNT) expect(declared.has(own)).toBe(true);
});

test("every history link can be looked up by id", () => {
  for (const link of historyLinks()) {
    const model = Prisma.dmmf.datamodel.models.find((entry) => entry.name === link.model);
    expect(model?.fields.some((field) => field.name === "id")).toBe(true);
    expect(model?.fields.some((field) => field.name === link.column)).toBe(true);
  }
});

test("a column that holds a staff id without a relation is classified", () => {
  // Portal users and platform-wide rows are not staff of an organisation.
  const notStaff = new Set(["RepairRequest.submittedByPortalUserId"]);
  const known = new Set(UNDECLARED_LINKS.map(key));
  const unclassified: string[] = [];
  for (const model of Prisma.dmmf.datamodel.models) {
    const declared = new Set(model.fields.flatMap((field) => (field.relationFromFields ?? []) as string[]));
    for (const field of model.fields) {
      if (field.kind !== "scalar" || field.type !== "String" || declared.has(field.name)) continue;
      if (!/(ById|UserId|userId|assignedToId)$/.test(field.name)) continue;
      const name = `${model.name}.${field.name}`;
      if (!known.has(name) && !notStaff.has(name)) unclassified.push(name);
    }
  }
  expect(unclassified).toEqual([]);
});

test("the refusal names what the person left behind and what to do instead", () => {
  expect(historyMessage("Ama", ["jobs", "payments"])).toBe(
    "Ama has history here (jobs, payments), so the account cannot be deleted. Archive it instead: that blocks sign-in and frees the seat.",
  );
  expect(historyMessage("Ama", ["jobs", "payments", "leads", "sales"])).toContain("(jobs, payments, leads and more)");
  expect(plainName("PartStockTransaction")).toBe("part stock transactions");
});

test("open work reads as a sentence", () => {
  expect(describeOpenWork({ jobs: 3, leads: 1, visits: 0, complaints: 2 })).toBe("3 open jobs, 1 lead and 2 complaints");
  expect(describeOpenWork({ jobs: 1, leads: 0, visits: 0, complaints: 0 })).toBe("1 open job");
  expect(openWorkTotal({ jobs: 0, leads: 0, visits: 0, complaints: 0 })).toBe(0);
});

test("the access changes made to a deleted account are kept, with who made them", async () => {
  const { accessChangesKept } = await import("@/lib/users/user-history");
  expect(
    accessChangesKept([
      { action: "ROLE_CHANGED", detail: "OPS to FINANCE", createdAt: new Date("2026-11-01T08:00:00Z"), actorUser: { name: "Amina" } },
      { action: "ARCHIVED", detail: null, createdAt: new Date("2026-11-02T08:00:00Z"), actorUser: null },
    ]),
  ).toEqual([
    { at: "2026-11-01T08:00:00.000Z", action: "ROLE_CHANGED", detail: "OPS to FINANCE", by: "Amina" },
    { at: "2026-11-02T08:00:00.000Z", action: "ARCHIVED", detail: null, by: "Unknown" },
  ]);
});
