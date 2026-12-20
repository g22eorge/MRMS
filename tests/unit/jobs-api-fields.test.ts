/**
 * The jobs API keeps client details and pay to the roles the pages show them
 * to (owner, 2026-12-20).
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { jobForViewer } from "@/lib/jobs/api-job-fields";

const job = { id: "j1", jobNumber: "J-1", client: { id: "c1", fullName: "Amina" }, deliveredTo: "Amina", clientBill: 300_000, externalTechBill: 120_000 };

test("an internal technician gets the job without the client or any money", () => {
  const seen = jobForViewer(job, { role: "TECHNICIAN_INTERNAL" });
  expect(seen).toEqual({ id: "j1", jobNumber: "J-1" });
});

test("an admin gets everything", () => {
  expect(jobForViewer(job, { role: "ADMIN" })).toEqual(job);
});

test("front desk sees the client and the price, not what the outside technician is paid", () => {
  const seen = jobForViewer(job, { role: "FRONT_DESK" });
  expect(seen.client).toBeDefined();
  expect(seen.clientBill).toBe(300_000);
  expect(seen.externalTechBill).toBeUndefined();
});

test("neither route returns the whole client row any more", () => {
  for (const file of ["app/api/jobs/route.ts", "app/api/jobs/[id]/route.ts"]) {
    const src = readFileSync(file, "utf8");
    expect(src).not.toContain("client: true");
    expect(src).toContain("jobForViewer(");
  }
});
