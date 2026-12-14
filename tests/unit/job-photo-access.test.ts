import { describe, expect, it } from "bun:test";

import { maySeePhotos, photosAllowed } from "@/lib/jobs/photo-access";

const now = new Date("2026-12-14T10:00:00Z").getTime();
const minutesAgo = (n: number) => new Date(now - n * 60_000);
const person = (role: string, id = "me") => ({ id, role, permissions: [] }) as unknown as Parameters<typeof photosAllowed>[0];
const job = { assignedToId: "tech", createdById: "me" };

describe("who may add photos to a job", () => {
  it("lets managers add any, and a technician only to their own job", () => {
    expect(photosAllowed(person("ADMIN", "x"), job, null, now)).toBe("any");
    expect(photosAllowed(person("OPS", "x"), job, null, now)).toBe("any");
    for (const role of ["TECHNICIAN_INTERNAL", "TECHNICIAN_EXTERNAL"]) {
      expect(photosAllowed(person(role, "tech"), job, null, now)).toBe("any");
      expect(photosAllowed(person(role, "other"), job, minutesAgo(1), now)).toBe("none");
    }
  });

  it('lets whoever booked the device in add "before" photos, for an hour', () => {
    expect(photosAllowed(person("FRONT_DESK"), job, minutesAgo(5), now)).toBe("before");
    expect(photosAllowed(person("FRONT_DESK"), job, minutesAgo(61), now)).toBe("none");
    expect(photosAllowed(person("FRONT_DESK"), job, null, now)).toBe("none");
    expect(photosAllowed(person("FRONT_DESK", "other"), job, minutesAgo(5), now)).toBe("none");
  });
});

describe("who may look at a job's photos", () => {
  it("is the office, sales, managers and the technician the job is given to", () => {
    for (const role of ["ADMIN", "OPS", "FRONT_DESK", "SALES", "SALES_RETAIL", "SALES_CORPORATE", "SALES_MANAGER", "MANAGER", "TECH_MANAGER", "OPERATIONS_MANAGER"] as const) expect(maySeePhotos({ id: "x", role }, job)).toBe(true);
    for (const role of ["FINANCE", "SALES_POS", "TECH_FIELD"] as const) expect(maySeePhotos({ id: "x", role }, job)).toBe(false);
    for (const role of ["TECHNICIAN_INTERNAL", "TECHNICIAN_EXTERNAL"] as const) {
      expect(maySeePhotos({ id: "tech", role }, job)).toBe(true);
      expect(maySeePhotos({ id: "other", role }, job)).toBe(false);
    }
  });
});
