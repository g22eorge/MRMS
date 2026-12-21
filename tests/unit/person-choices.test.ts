import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { CAN_BE_GIVEN_WORK, peopleForAssignment, peopleForFilter } from "@/lib/users/person-choices";

const removedAt = new Date("2026-12-01T00:00:00Z");
const people = [
  { id: "amina", name: "Amina", isActive: true, deletedAt: null },
  { id: "brian", name: "Brian", isActive: false, deletedAt: null }, // archived
  { id: "carol", name: "Carol", isActive: false, deletedAt: removedAt }, // removed
];

describe("who a person filter offers", () => {
  test("a removed person is left out; an archived one stays", () => {
    expect(peopleForFilter(people).map((p) => p.id)).toEqual(["amina", "brian"]);
    expect(peopleForFilter(people, "").map((p) => p.id)).toEqual(["amina", "brian"]);
    expect(peopleForFilter(people, "amina").map((p) => p.id)).toEqual(["amina", "brian"]);
  });

  test("a removed person stays while the list is filtered by them", () => {
    expect(peopleForFilter(people, "carol").map((p) => p.id)).toEqual(["amina", "brian", "carol"]);
  });

  test("the order given is kept", () => {
    expect(peopleForFilter([...people].reverse(), "carol").map((p) => p.id)).toEqual(["carol", "brian", "amina"]);
  });
});

describe("who can be given work", () => {
  test("never a removed or an archived person", () => {
    expect(peopleForAssignment(people).map((p) => p.id)).toEqual(["amina"]);
  });

  test("the condition for a write names both", () => {
    expect(CAN_BE_GIVEN_WORK).toEqual({ isActive: true, deletedAt: null });
  });
});

describe("the pages that pick a person use the rule", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  test.each(["app/(app)/payables/page.tsx", "app/(app)/payout-followups/page.tsx"])(
    "%s leaves a removed technician out of its filter unless chosen",
    (path) => {
      const src = read(path);
      expect(src).toContain("peopleForFilter(people, filters.tech)");
      // The removed mark has to be read for the rule to see it.
      expect(src).toMatch(/select: \{ id: true, name: true, deletedAt: true \}/);
    },
  );

  test.each([
    "app/(app)/jobs/[id]/page.tsx",
    "app/(app)/jobs/[id]/actions.ts",
    "app/(app)/field/new/page.tsx",
    "app/(app)/field/actions.ts",
    "lib/leads/assignees.ts",
  ])("%s gives work only to someone active and not removed", (path) => {
    expect(read(path)).toContain("...CAN_BE_GIVEN_WORK");
  });

  test.each(["app/(app)/sales/page.tsx", "app/(app)/sales/leads/[id]/page.tsx"])(
    "%s offers leads only to people who can take them",
    (path) => {
      expect(read(path)).toContain("leadAssigneeWhere(");
    },
  );

  test("a lead keeps the person it has, but a new person must be able to take it", () => {
    const src = read("app/(app)/sales/actions.ts");
    expect(src).toContain("parsed.data.assignedToId !== existing.assignedToId");
    // Edit details, the bulk follow-up spread, and creating a lead.
    expect(src.match(/\.\.\.leadAssigneeWhere\(orgId\)/g)?.length).toBe(3);
  });

  test("the technicians page does not count a removed technician", () => {
    const src = read("app/(app)/technicians/page.tsx");
    const counts = src.match(/prisma\.user\.count\(\{ where: \{[^}]*\}/g) ?? [];
    expect(counts.length).toBe(3);
    for (const count of counts) expect(count).toContain("deletedAt: null");
  });
});
