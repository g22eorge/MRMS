import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const read = (p: string) => readFileSync(p, "utf8");

describe("collection and delivery visits", () => {
  const actions = read("app/(app)/field/actions.ts");
  const completion = read("app/(app)/field/visit-completion.ts");

  test("completing a visit writes back to its job, once", () => {
    // Both ways a visit completes run the job side effects, and only on the
    // transition into COMPLETED, so re-saving a finished visit does nothing.
    expect(actions).toContain('if (status === "COMPLETED" && visit.status !== "COMPLETED") {');
    expect(actions).toContain("if (visit.status !== \"COMPLETED\") {\n    await applyVisitCompletion(");
  });

  test("a collection is recorded on the job and closes its pickup request", () => {
    expect(completion).toContain('action: "DEVICE_COLLECTED"');
    expect(completion).toContain('handoverMethod: "REQUEST_PICKUP", handoverStatus: "PENDING"');
  });

  test("a delivery moves the job through the job page's own status change", () => {
    expect(completion).toContain("await updateJobAction(form)");
    expect(completion).not.toContain("prisma.job.update");
    expect(completion).toContain('form.set("deliveryMethod", "DELIVERY")');
    // Completed only when nothing is owed; otherwise delivered and left open.
    expect(completion).toContain('const to = settled ? "COMPLETED" : "DELIVERED";');
  });

  test("Operations can be given a visit and can sign it off", () => {
    expect(read("app/(app)/field/new/page.tsx")).toContain('"OPS"');
    expect(actions).toContain("!can.recordFieldSignoffs(user) && !can.manageFieldVisits(user)");
  });

  test("the job page and intake offer scheduling, pre-filled", () => {
    expect(read("components/jobs/JobVisitsPanel.tsx")).toContain("/field/new?jobId=${jobId}&type=COLLECTION");
    expect(read("components/intake/IntakeClient.tsx")).toContain('type: "COLLECTION"');
  });
});
