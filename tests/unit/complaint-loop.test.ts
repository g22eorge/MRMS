import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { averageDays } from "@/lib/feedback/summary";

const root = join(import.meta.dir, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

beforeAll(() => {
  process.env.BETTER_AUTH_SECRET = "unit-test-secret-unit-test-secret";
  process.env.NEXT_PUBLIC_APP_URL = "https://shop.example/";
});

describe("messages a client gets about a complaint", () => {
  test("received: names the client and gives the reference", async () => {
    const { complaintReceivedText } = await import("@/lib/complaint-loop");
    const text = complaintReceivedText({ clientName: "Amina", complaintNumber: "EIS-CMP-2026-0004", shopName: "Eagle Info" });
    expect(text).toContain("Hi Amina, we have received your complaint. Your reference is EIS-CMP-2026-0004.");
    expect(text.endsWith("\n\nEagle Info")).toBe(true);
  });

  test("resolved: says what was done and where to answer; leaves out what is missing", async () => {
    const { complaintResolvedText } = await import("@/lib/complaint-loop");
    const full = complaintResolvedText({ clientName: "Amina", complaintNumber: "C-1", resolution: " Screen replaced free ", outcomeUrl: "https://x/y", shopName: "Shop" });
    expect(full).toContain("What we did: Screen replaced free");
    expect(full).toContain("Is it settled? Tell us here: https://x/y");
    const bare = complaintResolvedText({ clientName: "Amina", complaintNumber: "C-1", resolution: "  ", outcomeUrl: "", shopName: "Shop" });
    expect(bare).not.toContain("What we did");
    expect(bare).not.toContain("Is it settled");
  });

  test("the answer link carries the complaint's own key", async () => {
    const { complaintOutcomeUrl } = await import("@/lib/complaint-loop");
    const { feedbackKeyMatches } = await import("@/lib/feedback/token");
    const url = new URL(complaintOutcomeUrl("org_eis_01", { id: "cmp_1", complaintNumber: "EIS-CMP-2026-0004" }));
    expect(url.origin + url.pathname).toBe("https://shop.example/feedback/outcome");
    expect(url.searchParams.get("c")).toBe("EIS-CMP-2026-0004");
    expect(feedbackKeyMatches("complaint-outcome", "cmp_1", url.searchParams.get("k"))).toBe(true);
    expect(feedbackKeyMatches("complaint-outcome", "cmp_2", url.searchParams.get("k"))).toBe(false);
  });
});

describe("the rating link in the delivery message", () => {
  test("keeps the job number readable and carries the job's own key", async () => {
    const { jobRatingUrl } = await import("@/lib/feedback/job-rating");
    const { feedbackKeyMatches } = await import("@/lib/feedback/token");
    const link = jobRatingUrl("https://shop.example/", { id: "job_1", jobNumber: "EIS-3/2025/0042" });
    expect(link.startsWith("https://shop.example/feedback/rate?job=EIS-3/2025/0042&k=")).toBe(true);
    expect(feedbackKeyMatches("job-rating", "job_1", new URL(link).searchParams.get("k"))).toBe(true);
  });

  test("there is no link when the site address is not set", async () => {
    const { jobRatingUrl } = await import("@/lib/feedback/job-rating");
    expect(jobRatingUrl(undefined, { id: "job_1", jobNumber: "J-1" })).toBe("");
  });
});

describe("how long complaints take", () => {
  const day = 86_400_000;
  const at = (ms: number) => new Date(1_800_000_000_000 + ms);

  test("the average of the resolved ones, to one decimal place", () => {
    expect(averageDays([
      { createdAt: at(0), resolvedAt: at(day) },
      { createdAt: at(0), resolvedAt: at(2 * day + day / 2) },
      { createdAt: at(0), resolvedAt: null },
    ])).toBe(1.8);
  });

  test("nothing resolved gives no figure", () => {
    expect(averageDays([])).toBeNull();
    expect(averageDays([{ createdAt: at(0), resolvedAt: null }])).toBeNull();
  });
});

describe("every way a complaint is opened alerts staff", () => {
  test("the public form, the portal and a low rating all call complaintOpened", () => {
    for (const file of ["app/(public)/feedback/page.tsx", "app/(portal)/portal/complaints/page.tsx", "lib/feedback/job-rating.ts"]) {
      expect(read(file)).toContain("await complaintOpened(");
    }
  });

  test("the public pages check the link's key before showing or saving anything", () => {
    expect(read("app/(public)/feedback/rate/page.tsx")).toContain('feedbackKeyMatches("job-rating", job.id, key)');
    expect(read("app/(public)/feedback/outcome/page.tsx")).toContain('feedbackKeyMatches("complaint-outcome", complaint.id, key)');
  });
});
